import { readFileSync } from 'node:fs';
import { Controller, Get, Header, Module, Res, UseGuards } from '@nestjs/common';
import { ApiCookieAuth } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Response } from 'express';
import { createPublicClient, http } from 'viem';
import { baseSepolia } from 'viem/chains';
import { AuthModule, RequireRoles, RolesGuard, SessionGuard, sessionCookie } from './auth.js';
import { Database, DatabaseModule } from './database.js';

const deployment = JSON.parse(readFileSync(new URL('../../contracts/abi/base-sepolia.json', import.meta.url), 'utf8'));

type TrackedContract = {
  name: string;
  role: 'Active' | 'Active Escrow' | 'Historical Settlement Only';
  address: string;
  startBlock: number;
};

const trackedContracts: TrackedContract[] = [
  {
    name: 'EHRRegistry',
    role: 'Active',
    address: deployment.EHRRegistry.toLowerCase(),
    startBlock: Number(deployment.deploymentBlocks.EHRRegistry),
  },
  {
    name: 'ConsultationEscrow',
    role: 'Active Escrow',
    address: deployment.ConsultationEscrow.toLowerCase(),
    startBlock: Number(deployment.deploymentBlocks.ConsultationEscrow),
  },
  ...deployment.legacyEscrows.map((legacy: { address: string; startBlock: number }) => ({
    name: 'ConsultationEscrow (Legacy)',
    role: 'Historical Settlement Only' as const,
    address: legacy.address.toLowerCase(),
    startBlock: Number(legacy.startBlock),
  })),
];

const contracts = trackedContracts.map((entry) => entry.address);

async function finalizedHeight() {
  const url = process.env.BASE_SEPOLIA_RPC_URL;
  if (!url) throw new Error('RPC configuration missing');
  const client = createPublicClient({ chain: baseSepolia, transport: http(url, { timeout: 3500, retryCount: 0 }) });
  const [chain, block] = await Promise.all([client.getChainId(), client.getBlock({ blockTag: 'finalized' })]);
  if (chain !== deployment.chainId) throw new Error('Unexpected RPC chain');
  return block.number;
}

async function storageAvailable() {
  const token = process.env.PINATA_JWT;
  const gateway = new URL(process.env.PINATA_GATEWAY_URL ?? '');
  if (!token || gateway.protocol !== 'https:' || gateway.username || gateway.password) return false;
  const response = await fetch('https://api.pinata.cloud/v3/files/public?limit=1', {
    headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(3500),
  });
  await response.body?.cancel();
  return response.ok;
}

async function timed<T>(fn: () => Promise<T>): Promise<{ value: T; latencyMs: number }> {
  const started = performance.now();
  const value = await fn();
  return { value, latencyMs: Math.round(performance.now() - started) };
}

const healthCacheTtlMs = 15_000;

type CachedHealth = {
  expiresAt: number;
  httpStatus: number;
  body: {
    status: 'ok' | 'degraded';
    services: Record<'api' | 'database' | 'rpc' | 'pinata' | 'indexer', 'up' | 'down'>;
    lagBlocks: string | null;
  };
};

@Controller('health')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 30, ttl: 60_000 } })
class HealthController {
  private cached: CachedHealth | null = null;

  constructor(private readonly db: Database) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async health(@Res({ passthrough: true }) response: Response) {
    const useCache = process.env.NODE_ENV !== 'test';
    if (useCache && this.cached && Date.now() < this.cached.expiresAt) {
      response.status(this.cached.httpStatus);
      return this.cached.body;
    }

    const [checkpoints, finalized, storage] = await Promise.allSettled([
      this.db.query<{ last_block: string }>(
        'SELECT last_block FROM indexer_state WHERE chain_id = $1 AND contract = ANY($2::text[])',
        [deployment.chainId, contracts],
      ),
      finalizedHeight(),
      storageAvailable(),
    ]);
    let lagBlocks: string | null = null;
    if (checkpoints.status === 'fulfilled' && checkpoints.value.rows.length === contracts.length && finalized.status === 'fulfilled') {
      const lag = checkpoints.value.rows.reduce((maximum, row) => {
        const backlog = finalized.value - BigInt(row.last_block);
        return backlog > maximum ? backlog : maximum;
      }, 0n);
      lagBlocks = lag.toString();
    }
    const healthyIndexer = lagBlocks !== null && BigInt(lagBlocks) <= 200n;
    const services = {
      api: 'up' as const,
      database: checkpoints.status === 'fulfilled' ? ('up' as const) : ('down' as const),
      rpc: finalized.status === 'fulfilled' ? ('up' as const) : ('down' as const),
      pinata: storage.status === 'fulfilled' && storage.value ? ('up' as const) : ('down' as const),
      indexer: healthyIndexer ? ('up' as const) : ('down' as const),
    };
    const ok = Object.values(services).every((state) => state === 'up');
    const httpStatus = ok ? 200 : 503;
    const body = { status: ok ? ('ok' as const) : ('degraded' as const), services, lagBlocks };
    if (useCache) {
      this.cached = { expiresAt: Date.now() + healthCacheTtlMs, httpStatus, body };
    }
    response.status(httpStatus);
    return body;
  }
}

@ApiCookieAuth(sessionCookie)
@Controller('admin/system')
@UseGuards(SessionGuard, RolesGuard)
@RequireRoles('ADMIN')
class AdminSystemController {
  constructor(private readonly db: Database) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async system() {
    const [checkpoints, finalized, storage] = await Promise.allSettled([
      timed(() =>
        this.db.query<{ contract: string; last_block: string }>(
          'SELECT contract, last_block FROM indexer_state WHERE chain_id = $1 AND contract = ANY($2::text[])',
          [deployment.chainId, contracts],
        ),
      ),
      timed(() => finalizedHeight()),
      timed(() => storageAvailable()),
    ]);

    const checkpointByContract = new Map<string, bigint>();
    if (checkpoints.status === 'fulfilled') {
      for (const row of checkpoints.value.value.rows) {
        checkpointByContract.set(row.contract.toLowerCase(), BigInt(row.last_block));
      }
    }

    const finalizedBlock = finalized.status === 'fulfilled' ? finalized.value.value : null;
    const contractTelemetry = trackedContracts.map((entry) => {
      const lastProcessed = checkpointByContract.get(entry.address) ?? null;
      let lag: bigint | null = null;
      if (finalizedBlock !== null && lastProcessed !== null) {
        const diff = finalizedBlock - lastProcessed;
        lag = diff > 0n ? diff : 0n;
      }
      return {
        name: entry.name,
        role: entry.role,
        address: entry.address,
        startBlock: entry.startBlock,
        lastProcessedBlock: lastProcessed !== null ? lastProcessed.toString() : null,
        lagBlocks: lag !== null ? lag.toString() : null,
      };
    });

    const allTrackedHaveLag = contractTelemetry.every((item) => item.lagBlocks !== null);
    const maxLag = allTrackedHaveLag
      ? contractTelemetry.reduce((max, item) => {
          const val = BigInt(item.lagBlocks!);
          return val > max ? val : max;
        }, 0n)
      : null;

    const services = {
      api: 'up' as const,
      database: checkpoints.status === 'fulfilled' ? ('up' as const) : ('down' as const),
      rpc: finalized.status === 'fulfilled' ? ('up' as const) : ('down' as const),
      pinata: storage.status === 'fulfilled' && storage.value.value ? ('up' as const) : ('down' as const),
      indexer: maxLag !== null && maxLag <= 200n ? ('up' as const) : ('down' as const),
    };

    return {
      checkedAt: new Date().toISOString(),
      status: Object.values(services).every((s) => s === 'up') ? 'ok' : 'degraded',
      chainId: deployment.chainId,
      finalizedBlock: finalizedBlock !== null ? finalizedBlock.toString() : null,
      lagBlocks: maxLag !== null ? maxLag.toString() : null,
      services,
      probes: {
        databaseMs: checkpoints.status === 'fulfilled' ? checkpoints.value.latencyMs : null,
        rpcMs: finalized.status === 'fulfilled' ? finalized.value.latencyMs : null,
        pinataMs: storage.status === 'fulfilled' ? storage.value.latencyMs : null,
      },
      contracts: contractTelemetry,
    };
  }
}

@Module({
  imports: [AuthModule, DatabaseModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 30 }])],
  controllers: [HealthController, AdminSystemController],
})
export class HealthModule {}

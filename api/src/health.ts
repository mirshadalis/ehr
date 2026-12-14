import { readFileSync } from 'node:fs';
import { Controller, Get, Header, Module, Res } from '@nestjs/common';
import type { Response } from 'express';
import { createPublicClient, http } from 'viem';
import { baseSepolia } from 'viem/chains';
import { Database, DatabaseModule } from './database.js';

const deployment = JSON.parse(readFileSync(new URL('../../contracts/abi/base-sepolia.json', import.meta.url), 'utf8'));
const contracts = [deployment.EHRRegistry.toLowerCase(), deployment.ConsultationEscrow.toLowerCase(),
  ...deployment.legacyEscrows.map(({ address }: { address: string }) => address.toLowerCase())];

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

@Controller('health')
class HealthController {
  constructor(private readonly db: Database) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async health(@Res({ passthrough: true }) response: Response) {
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
      api: 'up',
      database: checkpoints.status === 'fulfilled' ? 'up' : 'down',
      rpc: finalized.status === 'fulfilled' ? 'up' : 'down',
      pinata: storage.status === 'fulfilled' && storage.value ? 'up' : 'down',
      indexer: healthyIndexer ? 'up' : 'down',
    };
    const ok = Object.values(services).every((state) => state === 'up');
    response.status(ok ? 200 : 503);
    return { status: ok ? 'ok' : 'degraded', services, lagBlocks };
  }
}

@Module({ imports: [DatabaseModule], controllers: [HealthController] })
export class HealthModule {}

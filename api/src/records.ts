import { createHash } from 'node:crypto';
import {
  BadGatewayException, BadRequestException, Body, ConflictException, Controller, Delete,
  ForbiddenException, Get, Header, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req,
  ServiceUnavailableException, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuthModule, CurrentWallet, requireOrigin, RequireRoles, RolesGuard, SessionGuard } from './auth.js';
import { Database } from './database.js';
import { PinataStorage } from './pinata.js';
import type { Pin } from './pinata.js';
import { readFileSync } from 'node:fs';
import { createPublicClient, http, parseAbi } from 'viem';
import type { Address } from 'viem';
import { baseSepolia } from 'viem/chains';

const deployment = JSON.parse(readFileSync(new URL('../../contracts/abi/base-sepolia.json', import.meta.url), 'utf8'));
const maxCiphertext = 10 * 1024 * 1024 + 16;
const maxPendingPerAuthor = 20;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const accessAbi = parseAbi(['function hasAccess(address patient, address doctor) view returns (bool)']);

async function hasLiveGrant(owner: string, doctor: string) {
  const url = process.env.BASE_SEPOLIA_RPC_URL;
  if (!url) throw new ServiceUnavailableException('Record authorization is unavailable');
  const client = createPublicClient({ chain: baseSepolia, transport: http(url, { timeout: 5000, retryCount: 0 }) });
  let allowed: boolean;
  try {
    if (await client.getChainId() !== baseSepolia.id) throw new Error('Unexpected chain');
    allowed = await client.readContract({
      address: deployment.EHRRegistry, abi: accessAbi, functionName: 'hasAccess',
      args: [owner as Address, doctor as Address], blockTag: 'latest',
    });
  } catch {
    throw new ServiceUnavailableException('Record authorization is unavailable');
  }
  return allowed;
}

async function requireLiveGrant(owner: string, doctor: string) {
  if (!await hasLiveGrant(owner, doctor)) throw new ForbiddenException('No active record grant');
}

function storage() {
  const jwt = process.env.PINATA_JWT;
  const gateway = process.env.PINATA_GATEWAY_URL;
  if (!jwt || !gateway) throw new ServiceUnavailableException('Record storage is unavailable');
  return new PinataStorage(jwt, gateway);
}

function hex(value: unknown, length: number) {
  if (typeof value !== 'string' || value.length !== length * 2 + 2 || !/^0x[0-9a-f]+$/i.test(value)) {
    throw new BadRequestException('Invalid encrypted record metadata');
  }
  return value.toLowerCase();
}

const anchorSql = `
  SELECT e.tx_hash FROM chain_events e
  WHERE e.chain_id = $2 AND e.contract = $3 AND e.name = 'RecordAdded'
  AND lower(e.data->>'patient') = r.owner_wallet AND lower(e.data->>'author') = r.author_wallet
  AND e.data->>'ciphertextHash' = r.ciphertext_hash
  ORDER BY e.block_number, e.log_index LIMIT 1`;

@Controller('records')
@UseGuards(SessionGuard, RolesGuard)
@RequireRoles('PATIENT', 'DOCTOR')
class RecordsController {
  constructor(private readonly db: Database) {}

  @Post()
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: maxCiphertext + 1, files: 1, fields: 11, fieldSize: 512, parts: 13 },
  }))
  async upload(
    @Req() req: Request, @CurrentWallet() wallet: string, @Body() body: Record<string, unknown>,
    @UploadedFile() file?: { buffer: Buffer<ArrayBuffer> },
  ) {
    requireOrigin(req);
    if (!file || file.buffer.length < 16 || file.buffer.length > maxCiphertext) {
      throw new BadRequestException('Invalid ciphertext size');
    }
    const { id, category } = body;
    if (typeof id !== 'string' || !uuid.test(id) || typeof category !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(category)) throw new BadRequestException('Invalid record ID or category');
    const hash = hex(body.ciphertextHash, 32);
    const iv = hex(body.iv, 12);
    const wrappedKey = hex(body.wrappedKey, 48);
    const keyIv = hex(body.keyIv, 12);
    const ephemeralPublicKey = hex(body.ephemeralPublicKey, 32);
    const owner = body.patient === undefined ? wallet : hex(body.patient, 20);
    const keys = [[wallet, wrappedKey, ephemeralPublicKey, keyIv]];
    if (owner !== wallet) {
      await requireLiveGrant(owner, wallet);
      keys.push([owner, hex(body.patientWrappedKey, 48), hex(body.patientEphemeralPublicKey, 32), hex(body.patientKeyIv, 12)]);
    }
    if ('0x' + createHash('sha256').update(file.buffer).digest('hex') !== hash) {
      throw new BadRequestException('Ciphertext hash mismatch');
    }
    const pinata = storage();
    const client = await this.db.connect();
    let pin: Pin | undefined;
    try {
      await client.query('BEGIN');
      const pending = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM records r
         WHERE r.author_wallet = $1 AND r.deleted_at IS NULL AND NOT EXISTS (${anchorSql})`,
        [wallet, deployment.chainId, deployment.EHRRegistry.toLowerCase()],
      );
      if ((pending.rows[0]?.count ?? 0) >= maxPendingPerAuthor) {
        throw new ConflictException('Too many unanchored pending uploads; anchor or delete existing records first');
      }
      const inserted = await client.query(
        `INSERT INTO records (id, owner_wallet, author_wallet, category, ciphertext_hash, iv)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
        [id, owner, wallet, category, hash, iv],
      );
      if (!inserted.rowCount) throw new ConflictException('Record ID or ciphertext already exists');
      for (const key of keys) {
        await client.query(
          `INSERT INTO record_keys (record_id, recipient, wrapped_key, ephemeral_public_key, iv)
           VALUES ($1, $2, $3, $4, $5)`, [id, ...key],
        );
      }
      try {
        pin = await pinata.upload(file.buffer, hash);
      } catch {
        throw new BadGatewayException('Ciphertext upload failed');
      }
      await client.query('UPDATE records SET pin_id = $2, cid = $3 WHERE id = $1', [id, pin.id, pin.cid]);
      if (owner !== wallet) await requireLiveGrant(owner, wallet);
      await client.query('COMMIT');
      return { id, ciphertextHash: hash, status: 'pending' };
    } catch (error) {
      await client.query('ROLLBACK');
      // A lost commit response is ambiguous. Preserve the pin if the row persisted or its status is unknown.
      if (pin) {
        const persisted = await client.query('SELECT 1 FROM records WHERE pin_id = $1', [pin.id]).catch(() => null);
        if (persisted?.rowCount === 0) await pinata.unpin(pin.id).catch(() => undefined);
      }
      throw error;
    } finally {
      client.release();
    }
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@CurrentWallet() wallet: string, @Query('patient') patient?: string) {
    const owner = patient === undefined ? wallet : hex(patient, 20);
    if (owner !== wallet) await requireLiveGrant(owner, wallet);
    const { rows } = await this.db.query(
      `SELECT r.id, r.category, r.created_at AS "createdAt",
              r.author_wallet AS author,
              r.ciphertext_hash AS "ciphertextHash", EXISTS (${anchorSql}) AS confirmed
       FROM records r WHERE r.owner_wallet = $1 AND r.deleted_at IS NULL
       AND ($1 = $4 OR ((r.author_wallet = $4 OR EXISTS (${anchorSql})) AND EXISTS (
         SELECT 1 FROM record_keys k WHERE k.record_id = r.id AND k.recipient = $4
       )))
       ORDER BY created_at DESC, id DESC LIMIT 100`,
      [owner, deployment.chainId, deployment.EHRRegistry.toLowerCase(), wallet],
    );
    return rows;
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async read(
    @CurrentWallet() wallet: string, @Param('id', ParseUUIDPipe) id: string, @Query('patient') patient?: string,
  ) {
    const owner = patient === undefined ? wallet : hex(patient, 20);
    if (owner !== wallet) await requireLiveGrant(owner, wallet);
    const { rows: [record] } = await this.db.query(
      `SELECT r.category, r.cid, r.iv, r.author_wallet AS author, r.ciphertext_hash AS "ciphertextHash", anchor.tx_hash AS "transactionHash",
              k.wrapped_key AS "wrappedKey", k.ephemeral_public_key AS "ephemeralPublicKey", k.iv AS "keyIv"
       FROM records r JOIN record_keys k ON k.record_id = r.id AND k.recipient = $1
       JOIN LATERAL (${anchorSql}) anchor ON true
       WHERE r.owner_wallet = $5 AND r.deleted_at IS NULL AND r.id = $4`,
      [wallet, deployment.chainId, deployment.EHRRegistry.toLowerCase(), id, owner],
    );
    if (!record) throw new NotFoundException('Record unavailable');
    const pinata = storage();
    let ciphertext: Buffer;
    try {
      ciphertext = await pinata.download(record.cid, record.ciphertextHash);
    } catch {
      throw new BadGatewayException('Ciphertext download failed');
    }
    if (owner !== wallet) await requireLiveGrant(owner, wallet);
    if (owner !== wallet) {
      const logged = await this.db.query(
        `INSERT INTO record_access_log (record_id, owner_wallet, doctor_wallet)
         SELECT r.id, r.owner_wallet, $3 FROM records r
         JOIN record_keys k ON k.record_id = r.id AND k.recipient = $3
         WHERE r.id = $1 AND r.owner_wallet = $2 AND r.deleted_at IS NULL`, [id, owner, wallet],
      );
      if (!logged.rowCount) throw new NotFoundException('Record unavailable');
    }
    const { category, iv, author, ciphertextHash, transactionHash, wrappedKey, ephemeralPublicKey, keyIv } = record;
    return { id, category, iv, author, ciphertextHash, transactionHash, ciphertext: ciphertext.toString('base64'),
      key: { wrappedKey, ephemeralPublicKey, iv: keyIv } };
  }

  @Delete(':id')
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async remove(@Req() req: Request, @CurrentWallet() wallet: string, @Param('id', ParseUUIDPipe) id: string) {
    requireOrigin(req);
    const { rows: [record] } = await this.db.query(
      `WITH removed AS (
         UPDATE records SET deleted_at = COALESCE(deleted_at, statement_timestamp())
         WHERE id = $1 AND owner_wallet = $2 RETURNING id, pin_id
       ), erased AS (
         DELETE FROM record_keys WHERE record_id IN (SELECT id FROM removed)
       )
       SELECT pin_id FROM removed`, [id, wallet],
    );
    if (!record) throw new NotFoundException('Record unavailable');
    if (record.pin_id) {
      const pinata = storage();
      try {
        await pinata.unpin(record.pin_id);
      } catch {
        throw new BadGatewayException('Record hidden. Retry to finish unpinning.');
      }
      await this.db.query('UPDATE records SET pin_id = NULL, cid = NULL WHERE id = $1', [id]);
    }
    return { deleted: true };
  }

  @Post(':id/keys/:recipient')
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async shareKey(
    @Req() req: Request, @CurrentWallet() wallet: string, @Param('id', ParseUUIDPipe) id: string,
    @Param('recipient') recipientInput: string, @Body() key: Record<string, unknown>,
  ) {
    requireOrigin(req);
    const recipient = hex(recipientInput, 20);
    if (recipient === wallet) throw new BadRequestException('A separate recipient is required');
    const wrappedKey = hex(key?.wrappedKey, 48);
    const ephemeral = hex(key?.ephemeralPublicKey, 32);
    const iv = hex(key?.iv, 12);
    await requireLiveGrant(wallet, recipient);
    const result = await this.db.query(
      `WITH active_record AS (
         SELECT r.id FROM records r
         WHERE r.id = $1 AND r.owner_wallet = $2 AND r.deleted_at IS NULL FOR UPDATE
       )
       INSERT INTO record_keys (record_id, recipient, wrapped_key, ephemeral_public_key, iv)
       SELECT id, $3, $4, $5, $6 FROM active_record
       ON CONFLICT (record_id, recipient) DO UPDATE SET wrapped_key = EXCLUDED.wrapped_key,
         ephemeral_public_key = EXCLUDED.ephemeral_public_key, iv = EXCLUDED.iv`,
      [id, wallet, recipient, wrappedKey, ephemeral, iv],
    );
    if (!result.rowCount) throw new NotFoundException('Record unavailable');
    return { shared: true };
  }

  @Delete('keys/:recipient')
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async removeRecipientKeys(
    @Req() req: Request, @CurrentWallet() wallet: string, @Param('recipient') recipientInput: string,
  ) {
    requireOrigin(req);
    const recipient = hex(recipientInput, 20);
    if (recipient === wallet) throw new BadRequestException('A separate recipient is required');
    if (await hasLiveGrant(wallet, recipient)) throw new ConflictException('Revoke the on-chain grant first');
    await this.db.query(
      `DELETE FROM record_keys k USING records r
       WHERE r.id = k.record_id AND r.owner_wallet = $1 AND k.recipient = $2`, [wallet, recipient],
    );
    return { deleted: true };
  }
}

@Controller('access-history')
@UseGuards(SessionGuard, RolesGuard)
@RequireRoles('PATIENT', 'DOCTOR')
class AccessHistoryController {
  constructor(private readonly db: Database) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@CurrentWallet() wallet: string) {
    const [grants, views] = await Promise.all([
      this.db.query(
        `SELECT name, block_number AS "blockNumber", tx_hash AS "transactionHash",
                data->>'doctor' AS doctor, data->>'expiresAt' AS "expiresAt"
         FROM chain_events
         WHERE chain_id = $1 AND contract = $2 AND name IN ('AccessGranted', 'AccessRevoked')
           AND lower(data->>'patient') = $3
         ORDER BY block_number DESC, log_index DESC LIMIT 100`,
        [deployment.chainId, deployment.EHRRegistry.toLowerCase(), wallet],
      ),
      this.db.query(
        `SELECT v.record_id AS "recordId", v.doctor_wallet AS doctor, u.name AS "doctorName", v.viewed_at AS "viewedAt"
         FROM record_access_log v LEFT JOIN users u ON u.wallet = v.doctor_wallet
         WHERE v.owner_wallet = $1 ORDER BY v.id DESC LIMIT 100`, [wallet],
      ),
    ]);
    return { grants: grants.rows, views: views.rows };
  }
}

@Controller('doctor/patients')
@UseGuards(SessionGuard, RolesGuard)
@RequireRoles('DOCTOR')
class DoctorPatientsController {
  constructor(private readonly db: Database) {}

  private async liveGrantedPage(doctor: string, after?: string) {
    const cursor = after === undefined ? '' : hex(after, 20);
    const { rows } = await this.db.query<{ wallet: string }>(
      `SELECT DISTINCT lower(data->>'patient') AS wallet FROM chain_events
       WHERE chain_id = $1 AND contract = $2 AND name = 'AccessGranted'
         AND lower(data->>'doctor') = $3 AND lower(data->>'patient') > $4
       ORDER BY wallet LIMIT 26`,
      [deployment.chainId, deployment.EHRRegistry.toLowerCase(), doctor, cursor],
    );
    const page = rows.slice(0, 25);
    const patients: string[] = [];
    for (const { wallet } of page) {
      if (await hasLiveGrant(wallet, doctor)) patients.push(wallet);
    }
    return { patients, nextCursor: rows.length > 25 ? page.at(-1)?.wallet ?? null : null };
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@CurrentWallet() doctor: string, @Query('after') after?: string) {
    return this.liveGrantedPage(doctor, after);
  }

  @Get('profiles')
  @Header('Cache-Control', 'no-store')
  async listProfiles(@CurrentWallet() doctor: string, @Query('after') after?: string) {
    const { patients, nextCursor } = await this.liveGrantedPage(doctor, after);
    if (patients.length === 0) return { patients: [], nextCursor };
    const { rows } = await this.db.query<{
      wallet: string;
      name: string | null;
      recordCount: number;
      confirmedCount: number;
      lastRecordAt: string | null;
    }>(
      `WITH granted AS (SELECT unnest($1::text[]) AS wallet)
       SELECT g.wallet,
              u.name,
              count(r.id)::int AS "recordCount",
              count(r.id) FILTER (WHERE EXISTS (${anchorSql}))::int AS "confirmedCount",
              max(r.created_at) AS "lastRecordAt"
       FROM granted g
       LEFT JOIN users u ON u.wallet = g.wallet
       LEFT JOIN records r ON r.owner_wallet = g.wallet AND r.deleted_at IS NULL
         AND (r.author_wallet = $4 OR EXISTS (${anchorSql}))
         AND EXISTS (SELECT 1 FROM record_keys k WHERE k.record_id = r.id AND k.recipient = $4)
       GROUP BY g.wallet, u.name
       ORDER BY g.wallet`,
      [patients, deployment.chainId, deployment.EHRRegistry.toLowerCase(), doctor],
    );
    return { patients: rows, nextCursor };
  }
}

@Module({
  imports: [AuthModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 20 }])],
  controllers: [RecordsController, AccessHistoryController, DoctorPatientsController],
})
export class RecordsModule {}

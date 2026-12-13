import { createHash } from 'node:crypto';
import {
  BadGatewayException, BadRequestException, Body, ConflictException, Controller, Delete,
  Get, Header, Module, NotFoundException, Param, ParseUUIDPipe, Post, Req,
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

const deployment = JSON.parse(readFileSync(new URL('../../contracts/abi/base-sepolia.json', import.meta.url), 'utf8'));
const maxCiphertext = 10 * 1024 * 1024 + 16;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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
  AND lower(e.data->>'patient') = r.owner_wallet AND lower(e.data->>'author') = r.owner_wallet
  AND e.data->>'ciphertextHash' = r.ciphertext_hash
  ORDER BY e.block_number, e.log_index LIMIT 1`;

@Controller('records')
@UseGuards(SessionGuard, RolesGuard)
@RequireRoles('PATIENT', 'DOCTOR')
class RecordsController {
  constructor(private readonly db: Database) {}

  @Post()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: maxCiphertext + 1, files: 1, fields: 7, fieldSize: 512, parts: 9 },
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
    if ('0x' + createHash('sha256').update(file.buffer).digest('hex') !== hash) {
      throw new BadRequestException('Ciphertext hash mismatch');
    }
    const pinata = storage();
    const client = await this.db.connect();
    let pin: Pin | undefined;
    try {
      await client.query('BEGIN');
      const inserted = await client.query(
        `INSERT INTO records (id, owner_wallet, category, ciphertext_hash, iv)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
        [id, wallet, category, hash, iv],
      );
      if (!inserted.rowCount) throw new ConflictException('Record ID or ciphertext already exists');
      await client.query(
        `INSERT INTO record_keys (record_id, recipient, wrapped_key, ephemeral_public_key, iv)
         VALUES ($1, $2, $3, $4, $5)`, [id, wallet, wrappedKey, ephemeralPublicKey, keyIv],
      );
      try {
        pin = await pinata.upload(file.buffer, hash);
      } catch {
        throw new BadGatewayException('Ciphertext upload failed');
      }
      await client.query('UPDATE records SET pin_id = $2, cid = $3 WHERE id = $1', [id, pin.id, pin.cid]);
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
  async list(@CurrentWallet() wallet: string) {
    const { rows } = await this.db.query(
      `SELECT r.id, r.category, r.created_at AS "createdAt",
              r.ciphertext_hash AS "ciphertextHash", EXISTS (${anchorSql}) AS confirmed
       FROM records r WHERE r.owner_wallet = $1 AND r.deleted_at IS NULL
       ORDER BY created_at DESC, id DESC LIMIT 100`,
      [wallet, deployment.chainId, deployment.EHRRegistry.toLowerCase()],
    );
    return rows;
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async read(@CurrentWallet() wallet: string, @Param('id', ParseUUIDPipe) id: string) {
    const { rows: [record] } = await this.db.query(
      `SELECT r.category, r.cid, r.iv, r.ciphertext_hash AS "ciphertextHash", anchor.tx_hash AS "transactionHash",
              k.wrapped_key AS "wrappedKey", k.ephemeral_public_key AS "ephemeralPublicKey", k.iv AS "keyIv"
       FROM records r JOIN record_keys k ON k.record_id = r.id AND k.recipient = $1
       JOIN LATERAL (${anchorSql}) anchor ON true
       WHERE r.owner_wallet = $1 AND r.deleted_at IS NULL AND r.id = $4`,
      [wallet, deployment.chainId, deployment.EHRRegistry.toLowerCase(), id],
    );
    if (!record) throw new NotFoundException('Record unavailable');
    const pinata = storage();
    try {
      const ciphertext = await pinata.download(record.cid, record.ciphertextHash);
      const { category, iv, ciphertextHash, transactionHash, wrappedKey, ephemeralPublicKey, keyIv } = record;
      return { id, category, iv, ciphertextHash, transactionHash, ciphertext: ciphertext.toString('base64'),
        key: { wrappedKey, ephemeralPublicKey, iv: keyIv } };
    } catch {
      throw new BadGatewayException('Ciphertext download failed');
    }
  }

  @Delete(':id')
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
}

@Module({
  imports: [AuthModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 20 }])],
  controllers: [RecordsController],
})
export class RecordsModule {}

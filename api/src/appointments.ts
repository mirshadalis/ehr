import { readFileSync } from 'node:fs';
import {
  BadRequestException, Body, ConflictException, Controller, Get, Header, Module, Post, Query, Req, UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiOperation, ApiQuery } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthModule, CurrentWallet, requireOrigin, RequireRoles, RolesGuard, SessionGuard, sessionCookie } from './auth.js';
import { Database, DatabaseModule } from './database.js';

const deployment = JSON.parse(readFileSync(new URL('../../contracts/abi/base-sepolia.json', import.meta.url), 'utf8'));
export const registryAddress = deployment.EHRRegistry.toLowerCase();
export const activeEscrow = deployment.ConsultationEscrow.toLowerCase();
const addresses = [activeEscrow, ...deployment.legacyEscrows.map(({ address }: { address: string }) => address.toLowerCase())];
export const escrow = [deployment.chainId, addresses] as const;

function transactionHash(value: unknown) {
  if (typeof value !== 'string' || !/^0x[0-9a-f]{64}$/i.test(value)) {
    throw new BadRequestException('A valid transaction hash is required');
  }
  return value.toLowerCase();
}

// Events, including cancellations and rebookings, are ordered by their canonical log position.
export const bookedSql = `
  SELECT b.contract AS escrow, b.data->>'id' AS id, lower(b.data->>'patient') AS patient, lower(b.data->>'doctor') AS doctor,
         b.data->>'slotId' AS "slotId", b.data->>'slotStart' AS "slotStart",
         b.data->>'amountWei' AS "amountWei", b.tx_hash AS "transactionHash",
         CASE COALESCE(status.data->>'status', '1')
           WHEN '1' THEN 'BOOKED' WHEN '2' THEN 'COMPLETED' WHEN '3' THEN 'CANCELLED'
           WHEN '4' THEN 'CLAIMED' WHEN '5' THEN 'DISPUTED'
         END AS status
  FROM chain_events b
  LEFT JOIN LATERAL (
    SELECT data FROM chain_events s WHERE s.chain_id = b.chain_id AND s.contract = b.contract
      AND s.name = 'StatusChanged' AND s.data->>'id' = b.data->>'id'
      AND (s.block_number, s.log_index) > (b.block_number, b.log_index)
    ORDER BY s.block_number DESC, s.log_index DESC LIMIT 1
  ) status ON true
  WHERE b.chain_id = $1 AND b.contract = ANY($2::text[]) AND b.name = 'Booked'`;

@ApiCookieAuth(sessionCookie)
@Controller('appointments')
@UseGuards(SessionGuard, RolesGuard)
@RequireRoles('PATIENT', 'DOCTOR')
class AppointmentsController {
  constructor(private readonly db: Database) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@CurrentWallet() wallet: string) {
    const { rows } = await this.db.query(
      bookedSql + ` AND $3 IN (lower(b.data->>'patient'), lower(b.data->>'doctor'))
        ORDER BY b.block_number DESC, b.log_index DESC LIMIT 100`, [...escrow, wallet],
    );
    return rows;
  }

  @Post()
  @ApiOperation({ summary: 'Verify a finalized escrow booking belonging to the signed-in patient' })
  @ApiBody({ schema: {
    type: 'object', required: ['txHash'],
    properties: { txHash: { type: 'string', pattern: '^0x[0-9a-fA-F]{64}$' } },
  } })
  @RequireRoles('PATIENT')
  @Header('Cache-Control', 'no-store')
  async verify(@Req() request: Request, @CurrentWallet() wallet: string, @Body() body: { txHash?: unknown }) {
    requireOrigin(request);
    const hash = transactionHash(body?.txHash);
    const { rows } = await this.db.query(
      bookedSql + ` AND b.tx_hash = $4 AND lower(b.data->>'patient') = $3
        AND EXISTS (
          SELECT 1 FROM chain_events p WHERE p.chain_id = b.chain_id AND p.contract = b.contract
            AND p.name = 'SlotPublished' AND lower(p.data->>'doctor') = lower(b.data->>'doctor')
            AND p.data->>'slotId' = b.data->>'slotId' AND p.data->>'slotStart' = b.data->>'slotStart'
            AND (p.block_number, p.log_index) < (b.block_number, b.log_index)
        ) LIMIT 2`, [...escrow, wallet, hash],
    );
    if (rows.length !== 1) throw new ConflictException('A finalized booking for this wallet is unavailable');
    return rows[0];
  }
}

@ApiCookieAuth(sessionCookie)
@Controller('slots')
@UseGuards(SessionGuard, RolesGuard)
@RequireRoles('PATIENT', 'DOCTOR')
class SlotsController {
  constructor(private readonly db: Database) {}

  @Get()
  @ApiOperation({ summary: 'List available finalized slots and the current indexed fee for a doctor' })
  @ApiQuery({ name: 'doctor', required: true, schema: { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' } })
  @Header('Cache-Control', 'no-store')
  async list(@Query('doctor') doctor?: string) {
    if (typeof doctor !== 'string' || !/^0x[0-9a-f]{40}$/i.test(doctor)) {
      throw new BadRequestException('A valid doctor wallet is required');
    }
    const { rows } = await this.db.query(
      `WITH latest_slots AS (
         SELECT DISTINCT ON (data->>'slotId') name, data
         FROM chain_events
         WHERE chain_id = $1 AND contract = $2 AND lower(data->>'doctor') = $3
           AND name IN ('SlotPublished', 'SlotWithdrawn')
         ORDER BY data->>'slotId', block_number DESC, log_index DESC
       ), latest_bookings AS (
         SELECT DISTINCT ON (data->>'slotId') data
         FROM chain_events
         WHERE chain_id = $1 AND contract = $2 AND lower(data->>'doctor') = $3 AND name = 'Booked'
         ORDER BY data->>'slotId', block_number DESC, log_index DESC
       ), fee AS (
         SELECT data->>'amountWei' AS "amountWei" FROM chain_events
         WHERE chain_id = $1 AND contract = $2 AND lower(data->>'doctor') = $3 AND name = 'FeeSet'
         ORDER BY block_number DESC, log_index DESC LIMIT 1
       )
       SELECT slots.data->>'slotId' AS "slotId", slots.data->>'slotStart' AS "slotStart", fee."amountWei"
       FROM latest_slots slots CROSS JOIN fee
       LEFT JOIN latest_bookings b ON b.data->>'slotId' = slots.data->>'slotId'
       WHERE slots.name = 'SlotPublished' AND (slots.data->>'slotStart')::numeric > extract(epoch FROM now())
         AND NOT EXISTS (
           SELECT 1 FROM users u WHERE u.wallet = $3 AND u.status = 'SUSPENDED'
         )
         AND (
           SELECT l.name FROM chain_events l
           WHERE l.chain_id = $1 AND l.contract = $4
             AND l.name IN ('DoctorApplied', 'DoctorVerified', 'DoctorSuspended')
             AND lower(l.data->>'doctor') = $3
           ORDER BY l.block_number DESC, l.log_index DESC LIMIT 1
         ) IS DISTINCT FROM 'DoctorSuspended'
         AND (b.data IS NULL OR EXISTS (
           SELECT 1 FROM chain_events s WHERE s.chain_id = $1 AND s.contract = $2
             AND s.name = 'StatusChanged' AND s.data->>'id' = b.data->>'id' AND s.data->>'status' = '3'
         ))
       ORDER BY (slots.data->>'slotStart')::numeric, slots.data->>'slotId' LIMIT 100`,
      [deployment.chainId, activeEscrow, doctor.toLowerCase(), registryAddress],
    );
    return rows;
  }
}

@ApiCookieAuth(sessionCookie)
@Controller('admin/appointments')
@UseGuards(SessionGuard, RolesGuard)
@RequireRoles('ADMIN')
class AdminAppointmentsController {
  constructor(private readonly db: Database) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async listAll() {
    const { rows } = await this.db.query(
      `SELECT * FROM (${bookedSql}) appointments
       ORDER BY "slotStart"::numeric DESC, id::numeric DESC LIMIT 100`, [...escrow],
    );
    return rows;
  }

  @Get('disputes')
  @Header('Cache-Control', 'no-store')
  async disputes() {
    const { rows } = await this.db.query(
      `SELECT * FROM (${bookedSql}) appointments WHERE status = 'DISPUTED'
       ORDER BY id::numeric DESC LIMIT 100`, [...escrow],
    );
    return rows;
  }
}

@Module({ imports: [AuthModule, DatabaseModule], controllers: [AppointmentsController, SlotsController, AdminAppointmentsController] })
export class AppointmentsModule {}

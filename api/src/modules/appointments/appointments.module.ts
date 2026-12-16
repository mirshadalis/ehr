import {
  BadRequestException, Body, ConflictException, Controller, Get, Header, Module, Post, Query, Req, UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiOperation, ApiQuery } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthModule, CurrentWallet, requireOrigin, RequireRoles, RolesGuard, SessionGuard, sessionCookie } from '../auth/auth.module.js';
import { activeEscrow, bookedSql, chainId, escrow, registryAddress } from '../../common/chain.js';
import { Database, DatabaseModule } from '../../common/database.js';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function transactionHash(value: unknown) {
  if (typeof value !== 'string' || !/^0x[0-9a-f]{64}$/i.test(value)) {
    throw new BadRequestException('A valid transaction hash is required');
  }
  return value.toLowerCase();
}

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
      [chainId, activeEscrow, doctor.toLowerCase(), registryAddress],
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

@ApiCookieAuth(sessionCookie)
@Controller('doctor/insights')
@UseGuards(SessionGuard, RolesGuard)
@RequireRoles('DOCTOR')
class DoctorInsightsController {
  constructor(private readonly db: Database) {}

  @Get()
  @ApiOperation({ summary: 'Appointment insights, monthly trends, availability, and top patients for the signed-in doctor' })
  @Header('Cache-Control', 'no-store')
  async summary(@CurrentWallet() doctor: string) {
    const [bookingsRes, openSlotsRes, feeRes] = await Promise.all([
      this.db.query<{
        id: string;
        patient: string;
        patientName: string | null;
        slotStart: string;
        amountWei: string;
        status: string;
      }>(
        `SELECT a.id, a.patient, u.name AS "patientName", a."slotStart", a."amountWei", a.status
         FROM (${bookedSql} AND lower(b.data->>'doctor') = $3) a
         LEFT JOIN users u ON u.wallet = a.patient
         ORDER BY a."slotStart"::numeric DESC`,
        [...escrow, doctor],
      ),
      this.db.query<{ slotId: string; slotStart: string }>(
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
         )
         SELECT slots.data->>'slotId' AS "slotId", slots.data->>'slotStart' AS "slotStart"
         FROM latest_slots slots
         LEFT JOIN latest_bookings b ON b.data->>'slotId' = slots.data->>'slotId'
         WHERE slots.name = 'SlotPublished' AND (slots.data->>'slotStart')::numeric > extract(epoch FROM now())
           AND (b.data IS NULL OR EXISTS (
             SELECT 1 FROM chain_events s WHERE s.chain_id = $1 AND s.contract = $2
               AND s.name = 'StatusChanged' AND s.data->>'id' = b.data->>'id' AND s.data->>'status' = '3'
           ))
         ORDER BY (slots.data->>'slotStart')::numeric ASC LIMIT 100`,
        [chainId, activeEscrow, doctor],
      ),
      this.db.query<{ feeWei: string }>(
        `SELECT data->>'amountWei' AS "feeWei"
         FROM chain_events
         WHERE chain_id = $1 AND contract = $2 AND lower(data->>'doctor') = $3 AND name = 'FeeSet'
         ORDER BY block_number DESC, log_index DESC LIMIT 1`,
        [chainId, activeEscrow, doctor],
      ),
    ]);

    let booked = 0;
    let completed = 0;
    let claimed = 0;
    let cancelled = 0;
    let disputed = 0;
    let settledWei = 0n;

    const now = new Date();
    const monthBuckets = new Map<string, { month: string; total: number; completed: number; booked: number; cancelled: number }>();
    for (let offset = 5; offset >= 0; offset -= 1) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      monthBuckets.set(key, {
        month: SHORT_MONTHS[d.getUTCMonth()],
        total: 0,
        completed: 0,
        booked: 0,
        cancelled: 0,
      });
    }

    const patientStats = new Map<
      string,
      { wallet: string; name: string | null; appointments: number; completed: number; lastVisitStart: number }
    >();

    for (const row of bookingsRes.rows) {
      const wei = BigInt(row.amountWei || '0');
      const isSettled = row.status === 'COMPLETED' || row.status === 'CLAIMED';
      if (row.status === 'BOOKED') booked += 1;
      else if (row.status === 'COMPLETED') completed += 1;
      else if (row.status === 'CLAIMED') claimed += 1;
      else if (row.status === 'CANCELLED') cancelled += 1;
      else if (row.status === 'DISPUTED') disputed += 1;
      if (isSettled) settledWei += wei;

      const slotSec = Number(row.slotStart);
      if (Number.isFinite(slotSec)) {
        const dt = new Date(slotSec * 1000);
        const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
        const bucket = monthBuckets.get(key);
        if (bucket) {
          bucket.total += 1;
          if (isSettled) bucket.completed += 1;
          else if (row.status === 'BOOKED') bucket.booked += 1;
          else if (row.status === 'CANCELLED') bucket.cancelled += 1;
        }
      }

      const pKey = row.patient.toLowerCase();
      const existing = patientStats.get(pKey) ?? {
        wallet: pKey,
        name: row.patientName,
        appointments: 0,
        completed: 0,
        lastVisitStart: 0,
      };
      existing.appointments += 1;
      if (isSettled) existing.completed += 1;
      if (Number.isFinite(slotSec) && slotSec > existing.lastVisitStart) existing.lastVisitStart = slotSec;
      if (!existing.name && row.patientName) existing.name = row.patientName;
      patientStats.set(pKey, existing);
    }

    const weeklyMap = new Map<string, { day: string; slotsCount: number; nextSlotStart: string | null }>();
    for (const day of WEEKDAYS) weeklyMap.set(day, { day, slotsCount: 0, nextSlotStart: null });
    for (const slot of openSlotsRes.rows) {
      const slotSec = Number(slot.slotStart);
      if (!Number.isFinite(slotSec)) continue;
      const dt = new Date(slotSec * 1000);
      const dayIdx = (dt.getUTCDay() + 6) % 7;
      const bucket = weeklyMap.get(WEEKDAYS[dayIdx]);
      if (bucket) {
        bucket.slotsCount += 1;
        if (!bucket.nextSlotStart) bucket.nextSlotStart = slot.slotStart;
      }
    }

    const totalAppointments = bookingsRes.rows.length;
    const totalCompleted = completed + claimed;
    const completionRate = totalAppointments > 0 ? Math.round((totalCompleted / totalAppointments) * 100) : 0;

    return {
      asOf: new Date().toISOString(),
      totals: {
        totalAppointments,
        booked,
        completed: totalCompleted,
        claimed,
        cancelled,
        disputed,
        openSlots: openSlotsRes.rows.length,
        uniquePatients: patientStats.size,
        settledWei: settledWei.toString(),
        feeWei: feeRes.rows[0]?.feeWei ?? null,
        completionRate,
      },
      monthlyTrend: Array.from(monthBuckets.values()),
      statusBreakdown: {
        completed: totalCompleted,
        booked,
        cancelled,
        disputed,
      },
      topPatients: Array.from(patientStats.values())
        .sort((a, b) => b.appointments - a.appointments || b.lastVisitStart - a.lastVisitStart)
        .slice(0, 5)
        .map((p) => ({
          wallet: p.wallet,
          name: p.name,
          appointments: p.appointments,
          completed: p.completed,
          lastVisitStart: p.lastVisitStart ? String(p.lastVisitStart) : null,
        })),
      weeklySchedule: Array.from(weeklyMap.values()),
    };
  }
}

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [AppointmentsController, SlotsController, AdminAppointmentsController, DoctorInsightsController],
})
export class AppointmentsModule {}

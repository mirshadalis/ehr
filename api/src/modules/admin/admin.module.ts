import { Controller, Get, Header, Module, UseGuards } from '@nestjs/common';
import { ApiCookieAuth } from '@nestjs/swagger';
import { ThrottlerModule } from '@nestjs/throttler';
import { activeEscrow, bookedSql, escrow, registryAddress } from '../../common/chain.js';
import { AuthModule, RequireRoles, RolesGuard, SessionGuard, sessionCookie } from '../auth/auth.module.js';
import { Database, DatabaseModule } from '../../common/database.js';
import { AdminRolesController } from './admin-roles.controller.js';

type BookingStatus = 'BOOKED' | 'COMPLETED' | 'CANCELLED' | 'CLAIMED' | 'DISPUTED';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatUtcShortDay(date: Date): string {
  return `${MONTHS[date.getUTCMonth()]} ${String(date.getUTCDate()).padStart(2, '0')}`;
}

@ApiCookieAuth(sessionCookie)
@Controller('admin')
@UseGuards(SessionGuard, RolesGuard)
@RequireRoles('ADMIN')
class AdminController {
  constructor(private readonly db: Database) {}

  @Get('doctors')
  @Header('Cache-Control', 'no-store')
  async doctors() {
    const { rows } = await this.db.query(
      `SELECT wallet, name, registration_number AS "registrationNumber", status FROM users
       WHERE role = 'DOCTOR' ORDER BY (status = 'PENDING') DESC, created_at DESC, wallet LIMIT 100`,
    );
    return rows;
  }

  @Get('users')
  @Header('Cache-Control', 'no-store')
  async users() {
    const { rows } = await this.db.query(
      'SELECT role, status, count(*)::int AS count FROM users GROUP BY role, status ORDER BY role, status',
    );
    return rows;
  }

  @Get('audit')
  @Header('Cache-Control', 'no-store')
  async audit() {
    const { rows } = await this.db.query(
      `SELECT name AS action, data->>'doctor' AS doctor, tx_hash AS "transactionHash"
       FROM chain_events
       WHERE chain_id = $1 AND contract = $2
         AND name IN ('DoctorApplied', 'DoctorVerified', 'DoctorSuspended')
       ORDER BY block_number DESC, log_index DESC LIMIT 100`,
      [escrow[0], registryAddress],
    );
    return rows;
  }

  @Get('stats')
  @Header('Cache-Control', 'no-store')
  async stats() {
    const [userGroups, recordCounts, bookings, openSlots, doctorFees] = await Promise.all([
      this.db.query<{ role: string; status: string; count: number }>(
        'SELECT role, status, count(*)::int AS count FROM users GROUP BY role, status',
      ),
      this.db.query<{ total: number }>(
        'SELECT count(*)::int AS total FROM records WHERE deleted_at IS NULL',
      ),
      this.db.query<{ doctor: string; patient: string; slotStart: string; amountWei: string; status: BookingStatus }>(
        `SELECT doctor, patient, "slotStart", "amountWei", status FROM (${bookedSql}) appointments`,
        [...escrow],
      ),
      this.db.query<{ doctor: string; openSlots: number }>(
        `WITH latest_slots AS (
           SELECT DISTINCT ON (lower(data->>'doctor'), data->>'slotId')
                  lower(data->>'doctor') AS doctor, name, data
           FROM chain_events
           WHERE chain_id = $1 AND contract = $2 AND name IN ('SlotPublished', 'SlotWithdrawn')
           ORDER BY lower(data->>'doctor'), data->>'slotId', block_number DESC, log_index DESC
         ), latest_bookings AS (
           SELECT DISTINCT ON (lower(data->>'doctor'), data->>'slotId')
                  lower(data->>'doctor') AS doctor, data
           FROM chain_events
           WHERE chain_id = $1 AND contract = $2 AND name = 'Booked'
           ORDER BY lower(data->>'doctor'), data->>'slotId', block_number DESC, log_index DESC
         )
         SELECT slots.doctor, count(*)::int AS "openSlots"
         FROM latest_slots slots
         LEFT JOIN latest_bookings b
           ON b.doctor = slots.doctor AND b.data->>'slotId' = slots.data->>'slotId'
         WHERE slots.name = 'SlotPublished'
           AND (slots.data->>'slotStart')::numeric > extract(epoch FROM now())
           AND (b.data IS NULL OR EXISTS (
             SELECT 1 FROM chain_events s
             WHERE s.chain_id = $1 AND s.contract = $2
               AND s.name = 'StatusChanged' AND s.data->>'id' = b.data->>'id' AND s.data->>'status' = '3'
           ))
         GROUP BY slots.doctor`,
        [escrow[0], activeEscrow],
      ),
      this.db.query<{ doctor: string; feeWei: string }>(
        `SELECT DISTINCT ON (lower(data->>'doctor'))
                lower(data->>'doctor') AS doctor, data->>'amountWei' AS "feeWei"
         FROM chain_events
         WHERE chain_id = $1 AND contract = $2 AND name = 'FeeSet'
         ORDER BY lower(data->>'doctor'), block_number DESC, log_index DESC`,
        [escrow[0], activeEscrow],
      ),
    ]);

    let users = 0;
    let activePatients = 0;
    let activeDoctors = 0;
    let pendingDoctors = 0;
    let suspendedDoctors = 0;
    for (const row of userGroups.rows) {
      users += row.count;
      if (row.role === 'PATIENT' && row.status === 'ACTIVE') activePatients += row.count;
      if (row.role === 'DOCTOR' && row.status === 'ACTIVE') activeDoctors += row.count;
      if (row.role === 'DOCTOR' && row.status === 'PENDING') pendingDoctors += row.count;
      if (row.role === 'DOCTOR' && row.status === 'SUSPENDED') suspendedDoctors += row.count;
    }

    const appointmentsByStatus: Record<BookingStatus, number> = {
      BOOKED: 0,
      COMPLETED: 0,
      CANCELLED: 0,
      CLAIMED: 0,
      DISPUTED: 0,
    };

    const today = new Date();
    const dailyBuckets = new Map<
      string,
      { date: string; day: string; completed: number; booked: number; cancelled: number; claimed: number; disputed: number; volumeWei: bigint }
    >();
    for (let offset = 13; offset >= 0; offset -= 1) {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset));
      const key = d.toISOString().slice(0, 10);
      dailyBuckets.set(key, {
        date: key,
        day: formatUtcShortDay(d),
        completed: 0,
        booked: 0,
        cancelled: 0,
        claimed: 0,
        disputed: 0,
        volumeWei: 0n,
      });
    }

    const doctorMap = new Map<
      string,
      {
        wallet: string;
        openSlots: number;
        totalAppointments: number;
        completedAppointments: number;
        bookedAppointments: number;
        cancelledAppointments: number;
        disputedAppointments: number;
        patients: Set<string>;
        feeWei: string | null;
        settledWei: bigint;
      }
    >();
    const ensureDoctor = (wallet: string) => {
      const key = wallet.toLowerCase();
      let entry = doctorMap.get(key);
      if (!entry) {
        entry = {
          wallet: key,
          openSlots: 0,
          totalAppointments: 0,
          completedAppointments: 0,
          bookedAppointments: 0,
          cancelledAppointments: 0,
          disputedAppointments: 0,
          patients: new Set<string>(),
          feeWei: null,
          settledWei: 0n,
        };
        doctorMap.set(key, entry);
      }
      return entry;
    };

    for (const row of openSlots.rows) ensureDoctor(row.doctor).openSlots = row.openSlots;
    for (const row of doctorFees.rows) ensureDoctor(row.doctor).feeWei = row.feeWei;

    let escrowVolumeWei = 0n;
    for (const booking of bookings.rows) {
      const status = booking.status;
      if (status in appointmentsByStatus) appointmentsByStatus[status] += 1;
      const wei = BigInt(booking.amountWei || '0');
      const isSettled = status === 'COMPLETED' || status === 'CLAIMED';
      if (isSettled) escrowVolumeWei += wei;

      const docEntry = ensureDoctor(booking.doctor);
      docEntry.totalAppointments += 1;
      if (booking.patient) docEntry.patients.add(booking.patient.toLowerCase());
      if (isSettled) {
        docEntry.completedAppointments += 1;
        docEntry.settledWei += wei;
      } else if (status === 'BOOKED') {
        docEntry.bookedAppointments += 1;
      } else if (status === 'CANCELLED') {
        docEntry.cancelledAppointments += 1;
      } else if (status === 'DISPUTED') {
        docEntry.disputedAppointments += 1;
      }

      const slotMs = Number(booking.slotStart) * 1000;
      if (Number.isFinite(slotMs)) {
        const key = new Date(slotMs).toISOString().slice(0, 10);
        const bucket = dailyBuckets.get(key);
        if (bucket) {
          if (status === 'COMPLETED') bucket.completed += 1;
          else if (status === 'BOOKED') bucket.booked += 1;
          else if (status === 'CANCELLED') bucket.cancelled += 1;
          else if (status === 'CLAIMED') bucket.claimed += 1;
          else if (status === 'DISPUTED') bucket.disputed += 1;
          if (isSettled) bucket.volumeWei += wei;
        }
      }
    }

    return {
      asOf: new Date().toISOString(),
      totals: {
        users,
        activePatients,
        activeDoctors,
        pendingDoctors,
        suspendedDoctors,
        recordsStored: recordCounts.rows[0]?.total ?? 0,
        appointmentsTotal: bookings.rows.length,
        appointmentsCompleted: appointmentsByStatus.COMPLETED + appointmentsByStatus.CLAIMED,
        appointmentsBooked: appointmentsByStatus.BOOKED,
        appointmentsCancelled: appointmentsByStatus.CANCELLED,
        appointmentsClaimed: appointmentsByStatus.CLAIMED,
        openDisputes: appointmentsByStatus.DISPUTED,
        escrowVolumeWei: escrowVolumeWei.toString(),
      },
      appointmentsByStatus,
      dailyAppointments: Array.from(dailyBuckets.values()).map((b) => ({
        date: b.date,
        day: b.day,
        completed: b.completed + b.claimed,
        booked: b.booked,
        cancelled: b.cancelled,
        claimed: b.claimed,
        disputed: b.disputed,
        volumeWei: b.volumeWei.toString(),
      })),
      doctorMetrics: Array.from(doctorMap.values()).map((d) => ({
        wallet: d.wallet,
        openSlots: d.openSlots,
        totalAppointments: d.totalAppointments,
        completedAppointments: d.completedAppointments,
        bookedAppointments: d.bookedAppointments,
        cancelledAppointments: d.cancelledAppointments,
        disputedAppointments: d.disputedAppointments,
        uniquePatients: d.patients.size,
        feeWei: d.feeWei,
        settledWei: d.settledWei.toString(),
      })),
    };
  }
}

@Module({
  imports: [AuthModule, DatabaseModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 20 }])],
  controllers: [AdminController, AdminRolesController],
})
export class AdminModule {}

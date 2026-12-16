import { randomUUID } from 'node:crypto';
import {
  BadRequestException, Body, Controller, Delete, Get, Header, Module, NotFoundException,
  Param, ParseUUIDPipe, Post, Query, Req, UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Request } from 'express';
import {
  AuthModule, CurrentWallet, requireOrigin, RequireRoles, RolesGuard, SessionGuard, sessionCookie,
} from '../auth/auth.module.js';
import { hex, requireLiveGrant } from '../../common/chain.js';
import { Database, DatabaseModule } from '../../common/database.js';

interface VitalRow {
  id: string;
  patientWallet: string;
  authorWallet: string;
  authorName: string | null;
  recordedAt: string;
  systolic: number | null;
  diastolic: number | null;
  heartRate: number | null;
  spo2: number | null;
  temperatureC: number | null;
  weightKg: number | null;
  heightCm: number | null;
  glucoseMgDl: number | null;
  notes: string | null;
}

function optionalInt(value: unknown, field: string, min: number, max: number): number | null {
  if (value === undefined || value === null || value === '') return null;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new BadRequestException(`${field} must be a whole number between ${min} and ${max}`);
  }
  return num;
}

function optionalFloat(value: unknown, field: string, min: number, max: number): number | null {
  if (value === undefined || value === null || value === '') return null;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new BadRequestException(`${field} must be between ${min} and ${max}`);
  }
  return Math.round(num * 10) / 10;
}

function computeBmi(weightKg: number | null, heightCm: number | null): number | null {
  if (weightKg === null || heightCm === null || heightCm <= 0) return null;
  const meters = heightCm / 100;
  return Math.round((weightKg / (meters * meters)) * 10) / 10;
}

function formatVital(row: VitalRow) {
  return {
    ...row,
    bmi: computeBmi(row.weightKg, row.heightCm),
  };
}

function buildLatestSummary(readings: ReturnType<typeof formatVital>[]) {
  let systolic: number | null = null;
  let diastolic: number | null = null;
  let heartRate: number | null = null;
  let spo2: number | null = null;
  let temperatureC: number | null = null;
  let weightKg: number | null = null;
  let heightCm: number | null = null;
  let glucoseMgDl: number | null = null;
  let recordedAt: string | null = readings[0]?.recordedAt ?? null;

  for (const r of readings) {
    if (systolic === null && r.systolic !== null && r.diastolic !== null) {
      systolic = r.systolic;
      diastolic = r.diastolic;
    }
    if (heartRate === null && r.heartRate !== null) heartRate = r.heartRate;
    if (spo2 === null && r.spo2 !== null) spo2 = r.spo2;
    if (temperatureC === null && r.temperatureC !== null) temperatureC = r.temperatureC;
    if (weightKg === null && r.weightKg !== null) weightKg = r.weightKg;
    if (heightCm === null && r.heightCm !== null) heightCm = r.heightCm;
    if (glucoseMgDl === null && r.glucoseMgDl !== null) glucoseMgDl = r.glucoseMgDl;
    if (!recordedAt) recordedAt = r.recordedAt;
  }

  return {
    recordedAt,
    systolic,
    diastolic,
    heartRate,
    spo2,
    temperatureC,
    weightKg,
    heightCm,
    bmi: computeBmi(weightKg, heightCm),
    glucoseMgDl,
  };
}

@ApiCookieAuth(sessionCookie)
@Controller('vitals')
@UseGuards(SessionGuard, RolesGuard)
@RequireRoles('PATIENT', 'DOCTOR')
class VitalsController {
  constructor(private readonly db: Database) {}

  @Get()
  @ApiOperation({ summary: 'List clinical vitals for the signed-in patient or a granted patient' })
  @ApiQuery({ name: 'patient', required: false, schema: { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' } })
  @Header('Cache-Control', 'no-store')
  async list(@CurrentWallet() wallet: string, @Query('patient') patient?: string) {
    const owner = patient === undefined ? wallet : hex(patient, 20);
    if (owner !== wallet) await requireLiveGrant(owner, wallet);

    const { rows } = await this.db.query<VitalRow>(
      `SELECT v.id,
              v.patient_wallet AS "patientWallet",
              v.author_wallet AS "authorWallet",
              u.name AS "authorName",
              v.recorded_at AS "recordedAt",
              v.systolic,
              v.diastolic,
              v.heart_rate AS "heartRate",
              v.spo2,
              v.temperature_c AS "temperatureC",
              v.weight_kg AS "weightKg",
              v.height_cm AS "heightCm",
              v.glucose_mg_dl AS "glucoseMgDl",
              v.notes
       FROM patient_vitals v
       LEFT JOIN users u ON u.wallet = v.author_wallet
       WHERE v.patient_wallet = $1
       ORDER BY v.recorded_at DESC, v.created_at DESC
       LIMIT 50`,
      [owner],
    );

    const history = rows.map(formatVital);
    return {
      latest: history[0] ?? null,
      summary: buildLatestSummary(history),
      history,
    };
  }

  @Post()
  @ApiOperation({ summary: 'Record a clinical vital signs reading for self or a granted patient' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        patient: { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' },
        recordedAt: { type: 'string', format: 'date-time' },
        systolic: { type: 'integer', minimum: 50, maximum: 260 },
        diastolic: { type: 'integer', minimum: 30, maximum: 180 },
        heartRate: { type: 'integer', minimum: 25, maximum: 240 },
        spo2: { type: 'integer', minimum: 50, maximum: 100 },
        temperatureC: { type: 'number', minimum: 30, maximum: 45 },
        weightKg: { type: 'number', minimum: 1, maximum: 400 },
        heightCm: { type: 'number', minimum: 30, maximum: 260 },
        glucoseMgDl: { type: 'integer', minimum: 20, maximum: 700 },
        notes: { type: 'string', maxLength: 280 },
      },
    },
  })
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async create(@Req() req: Request, @CurrentWallet() wallet: string, @Body() body: Record<string, unknown>) {
    requireOrigin(req);
    const owner = body?.patient === undefined || body?.patient === '' ? wallet : hex(body.patient, 20);
    if (owner !== wallet) await requireLiveGrant(owner, wallet);

    const systolic = optionalInt(body?.systolic, 'systolic', 50, 260);
    const diastolic = optionalInt(body?.diastolic, 'diastolic', 30, 180);
    if ((systolic === null) !== (diastolic === null)) {
      throw new BadRequestException('Provide both systolic and diastolic blood pressure values');
    }
    if (systolic !== null && diastolic !== null && diastolic >= systolic) {
      throw new BadRequestException('Diastolic blood pressure must be lower than systolic');
    }

    const heartRate = optionalInt(body?.heartRate, 'heartRate', 25, 240);
    const spo2 = optionalInt(body?.spo2, 'spo2', 50, 100);
    const temperatureC = optionalFloat(body?.temperatureC, 'temperatureC', 30, 45);
    const weightKg = optionalFloat(body?.weightKg, 'weightKg', 1, 400);
    const heightCm = optionalFloat(body?.heightCm, 'heightCm', 30, 260);
    const glucoseMgDl = optionalInt(body?.glucoseMgDl, 'glucoseMgDl', 20, 700);

    if (
      systolic === null &&
      heartRate === null &&
      spo2 === null &&
      temperatureC === null &&
      weightKg === null &&
      heightCm === null &&
      glucoseMgDl === null
    ) {
      throw new BadRequestException('Provide at least one vital sign measurement');
    }

    let notes: string | null = null;
    if (body?.notes !== undefined && body?.notes !== null) {
      if (typeof body.notes !== 'string') throw new BadRequestException('notes must be text');
      const trimmed = body.notes.trim();
      if (trimmed.length > 280) throw new BadRequestException('notes must be 280 characters or fewer');
      notes = trimmed || null;
    }

    let recordedAt = new Date().toISOString();
    if (body?.recordedAt !== undefined && body?.recordedAt !== null && body?.recordedAt !== '') {
      if (typeof body.recordedAt !== 'string') throw new BadRequestException('Invalid recordedAt timestamp');
      const parsed = new Date(body.recordedAt);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() > Date.now() + 86_400_000) {
        throw new BadRequestException('recordedAt must be a valid timestamp');
      }
      recordedAt = parsed.toISOString();
    }

    const id = randomUUID();
    const { rows } = await this.db.query<VitalRow>(
      `INSERT INTO patient_vitals (
         id, patient_wallet, author_wallet, recorded_at,
         systolic, diastolic, heart_rate, spo2,
         temperature_c, weight_kg, height_cm, glucose_mg_dl, notes
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING id,
                 patient_wallet AS "patientWallet",
                 author_wallet AS "authorWallet",
                 NULL::text AS "authorName",
                 recorded_at AS "recordedAt",
                 systolic,
                 diastolic,
                 heart_rate AS "heartRate",
                 spo2,
                 temperature_c AS "temperatureC",
                 weight_kg AS "weightKg",
                 height_cm AS "heightCm",
                 glucose_mg_dl AS "glucoseMgDl",
                 notes`,
      [
        id,
        owner,
        wallet,
        recordedAt,
        systolic,
        diastolic,
        heartRate,
        spo2,
        temperatureC,
        weightKg,
        heightCm,
        glucoseMgDl,
        notes,
      ],
    );

    return formatVital(rows[0]);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a clinical vital signs entry recorded by or belonging to the caller' })
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async remove(@Req() req: Request, @CurrentWallet() wallet: string, @Param('id', ParseUUIDPipe) id: string) {
    requireOrigin(req);
    const result = await this.db.query(
      'DELETE FROM patient_vitals WHERE id = $1 AND (patient_wallet = $2 OR author_wallet = $2)',
      [id, wallet],
    );
    if (!result.rowCount) throw new NotFoundException('Vital reading not found');
    return { deleted: true };
  }
}

@Module({
  imports: [AuthModule, DatabaseModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 20 }])],
  controllers: [VitalsController],
})
export class VitalsModule {}

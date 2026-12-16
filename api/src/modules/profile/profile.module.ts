import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException,
  Get, Header, Module, Patch, Req, UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiBody, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthModule, CurrentWallet, requireOrigin, RequireRoles, RolesGuard, SessionGuard, sessionCookie } from '../auth/auth.module.js';
import { Database } from '../../common/database.js';

const fields = 'wallet, role, name, status, public_key AS "publicKey", registration_number AS "registrationNumber"';

function parseProfile(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid profile');
  const values = body as Record<string, unknown>;
  const allowed = new Set(['role', 'name', 'registrationNumber', 'publicKey']);
  if (Object.keys(values).some((key) => !allowed.has(key))) throw new ForbiddenException('Profile field cannot be changed');
  const { role, name, registrationNumber, publicKey } = values;
  if (role !== undefined && role !== 'PATIENT' && role !== 'DOCTOR') {
    throw new ForbiddenException('Only patient registration and doctor applications are allowed');
  }
  if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.trim().length > 120)) {
    throw new BadRequestException('Name must contain 1 to 120 characters');
  }
  if (registrationNumber !== undefined &&
      (typeof registrationNumber !== 'string' || !registrationNumber.trim() || registrationNumber.trim().length > 80)) {
    throw new BadRequestException('Registration number must contain 1 to 80 characters');
  }
  if (publicKey !== undefined && (typeof publicKey !== 'string' || !/^0x[0-9a-f]{64}$/i.test(publicKey))) {
    throw new BadRequestException('Public key must be a 32-byte hex value');
  }
  return {
    role, name: typeof name === 'string' ? name.trim() : undefined,
    registrationNumber: typeof registrationNumber === 'string' ? registrationNumber.trim() : undefined,
    publicKey: typeof publicKey === 'string' ? publicKey.toLowerCase() : undefined,
  };
}

@ApiTags('Profiles')
@ApiCookieAuth(sessionCookie)
@Controller('me')
@UseGuards(SessionGuard)
class ProfileController {
  constructor(private readonly db: Database) {}

  @Get()
  @ApiOperation({ summary: 'Read the signed-in wallet profile' })
  @Header('Cache-Control', 'no-store')
  async getProfile(@CurrentWallet() wallet: string) {
    const result = await this.db.query(`SELECT ${fields} FROM "users" WHERE wallet = $1`, [wallet]);
    return { wallet, profile: result.rows[0] ?? null };
  }

  @Patch()
  @ApiOperation({ summary: 'Register as a patient, apply as a doctor, or update your profile' })
  @ApiBody({
    schema: {
      type: 'object', additionalProperties: false,
      properties: {
        role: { type: 'string', enum: ['PATIENT', 'DOCTOR'] },
        name: { type: 'string', maxLength: 120 },
        registrationNumber: { type: 'string', maxLength: 80 },
        publicKey: { type: 'string', pattern: '^0x[0-9a-fA-F]{64}$' },
      },
    },
  })
  @Header('Cache-Control', 'no-store')
  async updateProfile(@Req() req: Request, @CurrentWallet() wallet: string, @Body() body: unknown) {
    requireOrigin(req);
    const { role, name, registrationNumber, publicKey } = parseProfile(body);
    if (role) {
      if (!name || (role === 'DOCTOR' && !registrationNumber) || (role === 'PATIENT' && registrationNumber)) {
        throw new BadRequestException('Provide a name and, for doctors, a registration number');
      }
      const result = await this.db.query(
        `INSERT INTO "users" (id, wallet, role, name, status, registration_number, public_key, updated_at)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, statement_timestamp())
         ON CONFLICT (wallet) DO NOTHING RETURNING ${fields}`,
        [wallet, role, name, role === 'DOCTOR' ? 'PENDING' : 'ACTIVE', registrationNumber, publicKey],
      );
      if (!result.rowCount) throw new ConflictException('A profile already exists for this wallet');
      return result.rows[0];
    }

    if (registrationNumber !== undefined) throw new ForbiddenException('Registration number is set during application');
    if (name === undefined && publicKey === undefined) throw new BadRequestException('Provide a profile field to update');
    const result = await this.db.query(
      `UPDATE "users"
       SET name = COALESCE($2, name), public_key = COALESCE($3, public_key), updated_at = statement_timestamp()
       WHERE wallet = $1 RETURNING ${fields}`,
      [wallet, name, publicKey],
    );
    if (!result.rowCount) throw new ConflictException('Register a profile before updating it');
    return result.rows[0];
  }
}

@Controller('doctors')
@UseGuards(SessionGuard, RolesGuard)
@RequireRoles('PATIENT', 'DOCTOR')
class DoctorDirectoryController {
  constructor(private readonly db: Database) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list() {
    const { rows } = await this.db.query(
      "SELECT wallet, name FROM users WHERE role = 'DOCTOR' AND status = 'ACTIVE' ORDER BY name, wallet LIMIT 100",
    );
    return rows;
  }
}

@Module({ imports: [AuthModule], controllers: [ProfileController, DoctorDirectoryController] })
export class ProfileModule {}

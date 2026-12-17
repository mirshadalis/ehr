import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get, Header, NotFoundException,
  Param, Patch, Post, Req, UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiOperation } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import {
  CurrentWallet, requireOrigin, RequireRoles, RolesGuard, SessionGuard, sessionCookie,
} from '../auth/auth.module.js';
import { Database } from '../../common/database.js';

export type SystemRole = 'PATIENT' | 'DOCTOR' | 'ADMIN';
export type AccountStatus = 'ACTIVE' | 'PENDING' | 'SUSPENDED';

export const PLATFORM_PERMISSIONS = [
  { key: 'portal:access', label: 'Portal Sign-In', scope: 'General', description: 'Authenticate and open assigned EHR portal workspace' },
  { key: 'appointments:book', label: 'Book Appointments', scope: 'Patient', description: 'Browse verified clinicians and reserve escrow slots' },
  { key: 'appointments:manage_slots', label: 'Manage Slots & Fees', scope: 'Doctor', description: 'Publish/withdraw 30-minute slots and set consultation fees' },
  { key: 'records:upload', label: 'Upload Vault Records', scope: 'Clinical', description: 'Encrypt and upload records to IPFS/Base Sepolia' },
  { key: 'records:share', label: 'Manage Access Grants', scope: 'Patient', description: 'Grant and revoke on-chain X25519 doctor access' },
  { key: 'vitals:track', label: 'Clinical Vitals', scope: 'Clinical', description: 'Log and review clinical vital sign readings' },
  { key: 'admin:verify_doctors', label: 'Verify Clinicians', scope: 'Governance', description: 'Approve or suspend doctor applications on registry' },
  { key: 'admin:resolve_disputes', label: 'Resolve Disputes', scope: 'Governance', description: 'Release or refund frozen consultation escrow disputes' },
  { key: 'admin:manage_roles', label: 'Manage Roles & Access', scope: 'Governance', description: 'Create platform roles and suspend/restore platform accounts' },
] as const;

const VALID_PERMISSION_SET = new Set<string>(PLATFORM_PERMISSIONS.map((p) => p.key));
const VALID_ROLES = new Set<string>(['PATIENT', 'DOCTOR', 'ADMIN']);
const VALID_STATUSES = new Set<string>(['ACTIVE', 'PENDING', 'SUSPENDED']);
const WALLET_REGEX = /^0x[0-9a-f]{40}$/i;
const SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{1,62}$/;

function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function parsePermissions(raw: unknown, field = 'permissions'): string[] {
  if (!Array.isArray(raw)) throw new BadRequestException(`${field} must be an array of permission keys`);
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string' || !VALID_PERMISSION_SET.has(item)) {
      throw new BadRequestException(`Unknown platform permission in ${field}`);
    }
    unique.add(item);
  }
  return Array.from(unique);
}

function parseWalletParam(raw: string): string {
  if (!WALLET_REGEX.test(raw)) throw new BadRequestException('A valid 20-byte wallet address is required');
  return raw.toLowerCase();
}

@ApiCookieAuth(sessionCookie)
@Controller('admin')
@UseGuards(SessionGuard, RolesGuard)
@RequireRoles('ADMIN')
export class AdminRolesController {
  constructor(private readonly db: Database) {}

  @Get('roles')
  @ApiOperation({ summary: 'List built-in and custom platform roles along with the platform permissions catalog' })
  @Header('Cache-Control', 'no-store')
  async listRoles() {
    const { rows } = await this.db.query<{
      slug: string;
      name: string;
      baseRole: SystemRole;
      description: string | null;
      permissions: string[];
      isSystem: boolean;
      assignedCount: number;
    }>(
      `SELECT r.slug,
              r.name,
              r.base_role AS "baseRole",
              r.description,
              r.permissions,
              r.is_system AS "isSystem",
              (
                SELECT count(*)::int FROM users u
                WHERE u.role_slug = r.slug
                   OR (u.role_slug IS NULL AND lower(u.role::text) = r.slug)
              ) AS "assignedCount"
       FROM platform_roles r
       ORDER BY r.is_system DESC, r.base_role, r.name`,
    );

    return {
      permissionsCatalog: PLATFORM_PERMISSIONS,
      roles: rows,
    };
  }

  @Post('roles')
  @ApiOperation({ summary: 'Create a custom platform role (platform access only, no PHI decryption)' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['name', 'baseRole', 'permissions'],
      properties: {
        name: { type: 'string', maxLength: 80 },
        slug: { type: 'string', maxLength: 64 },
        baseRole: { type: 'string', enum: ['PATIENT', 'DOCTOR', 'ADMIN'] },
        description: { type: 'string', maxLength: 240 },
        permissions: { type: 'array', items: { type: 'string' } },
      },
    },
  })
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async createRole(@Req() req: Request, @Body() body: Record<string, unknown>) {
    requireOrigin(req);
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 80) throw new BadRequestException('Role name must be 1 to 80 characters');
    const baseRole = typeof body?.baseRole === 'string' ? body.baseRole.toUpperCase() : '';
    if (!VALID_ROLES.has(baseRole)) throw new BadRequestException('baseRole must be PATIENT, DOCTOR, or ADMIN');
    const rawSlug = typeof body?.slug === 'string' && body.slug.trim() ? body.slug : name;
    const slug = normalizeSlug(rawSlug);
    if (!SLUG_REGEX.test(slug)) throw new BadRequestException('Role slug must be 2–63 lowercase letters, numbers, hyphens, or underscores');
    const permissions = parsePermissions(body?.permissions);
    const description =
      typeof body?.description === 'string' && body.description.trim()
        ? body.description.trim().slice(0, 240)
        : null;

    const { rows } = await this.db.query(
      `INSERT INTO platform_roles (slug, name, base_role, description, permissions, is_system, updated_at)
       VALUES ($1, $2, $3, $4, $5::text[], false, statement_timestamp())
       ON CONFLICT (slug) DO NOTHING
       RETURNING slug, name, base_role AS "baseRole", description, permissions, is_system AS "isSystem"`,
      [slug, name, baseRole, description, permissions],
    );
    if (!rows[0]) throw new ConflictException(`Platform role "${slug}" already exists`);
    return { ...rows[0], assignedCount: 0 };
  }

  @Patch('roles/:slug')
  @ApiOperation({ summary: 'Update a custom platform role name, description, or permissions' })
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async updateRole(
    @Req() req: Request,
    @Param('slug') rawSlug: string,
    @Body() body: Record<string, unknown>,
  ) {
    requireOrigin(req);
    const slug = normalizeSlug(rawSlug);
    const existing = await this.db.query<{ slug: string; isSystem: boolean }>(
      'SELECT slug, is_system AS "isSystem" FROM platform_roles WHERE slug = $1',
      [slug],
    );
    if (!existing.rows[0]) throw new NotFoundException('Platform role not found');
    if (existing.rows[0].isSystem) {
      throw new BadRequestException('Built-in system roles cannot be modified; create a custom role instead');
    }

    const name =
      body?.name === undefined
        ? null
        : typeof body.name === 'string' && body.name.trim() && body.name.trim().length <= 80
          ? body.name.trim()
          : (() => {
              throw new BadRequestException('Role name must be 1 to 80 characters');
            })();
    const description =
      body?.description === undefined
        ? undefined
        : typeof body.description === 'string'
          ? body.description.trim().slice(0, 240) || null
          : null;
    const permissions = body?.permissions === undefined ? null : parsePermissions(body.permissions);

    const { rows } = await this.db.query(
      `UPDATE platform_roles
       SET name = COALESCE($2, name),
           description = CASE WHEN $3::boolean THEN $4 ELSE description END,
           permissions = COALESCE($5::text[], permissions),
           updated_at = statement_timestamp()
       WHERE slug = $1
       RETURNING slug, name, base_role AS "baseRole", description, permissions, is_system AS "isSystem"`,
      [slug, name, description !== undefined, description ?? null, permissions],
    );
    return rows[0];
  }

  @Delete('roles/:slug')
  @ApiOperation({ summary: 'Delete a custom platform role and revert assigned users to their base system role' })
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async deleteRole(@Req() req: Request, @Param('slug') rawSlug: string) {
    requireOrigin(req);
    const slug = normalizeSlug(rawSlug);
    const existing = await this.db.query<{ slug: string; isSystem: boolean }>(
      'SELECT slug, is_system AS "isSystem" FROM platform_roles WHERE slug = $1',
      [slug],
    );
    if (!existing.rows[0]) throw new NotFoundException('Platform role not found');
    if (existing.rows[0].isSystem) throw new BadRequestException('Built-in system roles cannot be deleted');

    await this.db.query('UPDATE users SET role_slug = NULL, updated_at = statement_timestamp() WHERE role_slug = $1', [slug]);
    await this.db.query('DELETE FROM platform_roles WHERE slug = $1', [slug]);
    return { deleted: true, slug };
  }

  @Get('accounts')
  @ApiOperation({ summary: 'List platform accounts with role, status, revoked permissions, and active sessions (patient names redacted)' })
  @Header('Cache-Control', 'no-store')
  async listAccounts() {
    const { rows } = await this.db.query<{
      wallet: string;
      role: SystemRole;
      roleSlug: string | null;
      name: string | null;
      registrationNumber: string | null;
      status: AccountStatus;
      revokedPermissions: string[];
      activeSessions: number;
      createdAt: string;
    }>(
      `SELECT u.wallet,
              u.role,
              u.role_slug AS "roleSlug",
              CASE WHEN u.role = 'PATIENT' THEN NULL ELSE u.name END AS name,
              u.registration_number AS "registrationNumber",
              u.status,
              COALESCE(u.revoked_permissions, ARRAY[]::text[]) AS "revokedPermissions",
              (
                SELECT count(*)::int FROM auth_sessions s
                WHERE s.wallet = u.wallet AND s.expires_at > statement_timestamp()
              ) AS "activeSessions",
              u.created_at AS "createdAt"
       FROM users u
       ORDER BY (u.role = 'ADMIN') DESC, (u.status = 'SUSPENDED') DESC, u.created_at DESC, u.wallet
       LIMIT 200`,
    );
    return rows;
  }

  @Post('accounts')
  @ApiOperation({ summary: 'Provision a new wallet with a platform role and status' })
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async createAccount(@Req() req: Request, @Body() body: Record<string, unknown>) {
    requireOrigin(req);
    const wallet = parseWalletParam(typeof body?.wallet === 'string' ? body.wallet.trim() : '');
    let role = typeof body?.role === 'string' ? body.role.toUpperCase() : '';
    let roleSlug: string | null = null;

    if (typeof body?.roleSlug === 'string' && body.roleSlug.trim()) {
      const candidateSlug = normalizeSlug(body.roleSlug);
      const found = await this.db.query<{ slug: string; baseRole: SystemRole }>(
        'SELECT slug, base_role AS "baseRole" FROM platform_roles WHERE slug = $1',
        [candidateSlug],
      );
      if (!found.rows[0]) throw new BadRequestException(`Unknown platform role "${candidateSlug}"`);
      roleSlug = found.rows[0].slug;
      role = found.rows[0].baseRole;
    }

    if (!VALID_ROLES.has(role)) throw new BadRequestException('role must be PATIENT, DOCTOR, or ADMIN');
    const status = typeof body?.status === 'string' ? body.status.toUpperCase() : 'ACTIVE';
    if (!VALID_STATUSES.has(status)) throw new BadRequestException('status must be ACTIVE, PENDING, or SUSPENDED');

    const rawName = typeof body?.name === 'string' ? body.name.trim() : '';
    if (role !== 'PATIENT' && (!rawName || rawName.length > 120)) {
      throw new BadRequestException('Display name (1–120 chars) is required for DOCTOR and ADMIN accounts');
    }
    const name = role === 'PATIENT' ? (rawName.slice(0, 120) || null) : rawName;
    const reg =
      role === 'DOCTOR' && typeof body?.registrationNumber === 'string' && body.registrationNumber.trim()
        ? body.registrationNumber.trim().slice(0, 80)
        : null;

    const { rows } = await this.db.query(
      `INSERT INTO users (id, wallet, role, role_slug, name, registration_number, status, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, statement_timestamp())
       ON CONFLICT (wallet) DO NOTHING
       RETURNING wallet, role, role_slug AS "roleSlug",
                 CASE WHEN role = 'PATIENT' THEN NULL ELSE name END AS name,
                 registration_number AS "registrationNumber",
                 status,
                 COALESCE(revoked_permissions, ARRAY[]::text[]) AS "revokedPermissions",
                 0::int AS "activeSessions",
                 created_at AS "createdAt"`,
      [wallet, role, roleSlug, name, reg, status],
    );
    if (!rows[0]) throw new ConflictException('An account already exists for this wallet');
    return rows[0];
  }

  @Patch('accounts/:wallet')
  @ApiOperation({ summary: 'Update a platform account role, custom role, status, or revoked platform permissions' })
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async updateAccount(
    @Req() req: Request,
    @CurrentWallet() caller: string,
    @Param('wallet') walletParam: string,
    @Body() body: Record<string, unknown>,
  ) {
    requireOrigin(req);
    const targetWallet = parseWalletParam(walletParam);
    const existingRes = await this.db.query<{
      wallet: string;
      role: SystemRole;
      roleSlug: string | null;
      status: AccountStatus;
      revokedPermissions: string[];
    }>(
      `SELECT wallet, role, role_slug AS "roleSlug", status,
              COALESCE(revoked_permissions, ARRAY[]::text[]) AS "revokedPermissions"
       FROM users WHERE wallet = $1`,
      [targetWallet],
    );
    const current = existingRes.rows[0];
    if (!current) throw new NotFoundException('Account not found');

    let nextRole: SystemRole = current.role;
    let nextRoleSlug: string | null = current.roleSlug;
    let nextStatus: AccountStatus = current.status;
    let nextRevoked: string[] = current.revokedPermissions;

    if (body?.role !== undefined) {
      const candidate = typeof body.role === 'string' ? body.role.toUpperCase() : '';
      if (!VALID_ROLES.has(candidate)) throw new BadRequestException('Invalid role');
      nextRole = candidate as SystemRole;
      if (candidate !== current.role) nextRoleSlug = null;
    }

    if (body?.roleSlug !== undefined) {
      if (body.roleSlug === null || body.roleSlug === '') {
        nextRoleSlug = null;
      } else if (typeof body.roleSlug === 'string') {
        const candidateSlug = normalizeSlug(body.roleSlug);
        const found = await this.db.query<{ slug: string; baseRole: SystemRole }>(
          'SELECT slug, base_role AS "baseRole" FROM platform_roles WHERE slug = $1',
          [candidateSlug],
        );
        if (!found.rows[0]) throw new BadRequestException(`Unknown platform role "${candidateSlug}"`);
        nextRoleSlug = found.rows[0].slug;
        nextRole = found.rows[0].baseRole;
      } else {
        throw new BadRequestException('Invalid roleSlug');
      }
    }

    if (body?.status !== undefined) {
      const candidate = typeof body.status === 'string' ? body.status.toUpperCase() : '';
      if (!VALID_STATUSES.has(candidate)) throw new BadRequestException('Invalid status');
      nextStatus = candidate as AccountStatus;
    }

    if (body?.revokedPermissions !== undefined) {
      nextRevoked = parsePermissions(body.revokedPermissions, 'revokedPermissions');
      if (nextRevoked.includes('portal:access')) {
        nextStatus = 'SUSPENDED';
      }
    }

    const isSelf = targetWallet === caller.toLowerCase();
    if (isSelf) {
      if (nextStatus !== 'ACTIVE' || nextRole !== 'ADMIN' || nextRevoked.includes('admin:manage_roles')) {
        throw new BadRequestException('You cannot suspend, demote, or revoke role management on your own admin account');
      }
    }

    // Prevent leaving zero active ADMIN accounts
    const losingActiveAdmin =
      current.role === 'ADMIN' &&
      current.status === 'ACTIVE' &&
      (nextRole !== 'ADMIN' || nextStatus !== 'ACTIVE');
    if (losingActiveAdmin) {
      const countRes = await this.db.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'",
      );
      if ((countRes.rows[0]?.count ?? 0) <= 1) {
        throw new ConflictException('At least one active ADMIN account is required');
      }
    }

    const { rows } = await this.db.query(
      `UPDATE users
       SET role = $2,
           role_slug = $3,
           status = $4,
           revoked_permissions = $5::text[],
           updated_at = statement_timestamp()
       WHERE wallet = $1
       RETURNING wallet, role, role_slug AS "roleSlug",
                 CASE WHEN role = 'PATIENT' THEN NULL ELSE name END AS name,
                 registration_number AS "registrationNumber",
                 status,
                 COALESCE(revoked_permissions, ARRAY[]::text[]) AS "revokedPermissions",
                 created_at AS "createdAt"`,
      [targetWallet, nextRole, nextRoleSlug, nextStatus, nextRevoked],
    );

    const shouldTerminateSessions =
      nextStatus === 'SUSPENDED' ||
      nextRole !== current.role ||
      nextRevoked.length > current.revokedPermissions.length;

    let revokedSessions = 0;
    if (shouldTerminateSessions) {
      const del = await this.db.query('DELETE FROM "auth_sessions" WHERE wallet = $1', [targetWallet]);
      revokedSessions = del.rowCount ?? 0;
    }

    return {
      ...rows[0],
      activeSessions: shouldTerminateSessions ? 0 : undefined,
      revokedSessions,
    };
  }

  @Post('accounts/:wallet/revoke-sessions')
  @ApiOperation({ summary: 'Immediately terminate all active platform sessions for a wallet' })
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async revokeSessions(
    @Req() req: Request,
    @CurrentWallet() caller: string,
    @Param('wallet') walletParam: string,
  ) {
    requireOrigin(req);
    const targetWallet = parseWalletParam(walletParam);
    if (targetWallet === caller.toLowerCase()) {
      throw new BadRequestException('Use sign out to end your own active session');
    }
    const del = await this.db.query('DELETE FROM "auth_sessions" WHERE wallet = $1', [targetWallet]);
    return { wallet: targetWallet, revokedSessions: del.rowCount ?? 0 };
  }
}

import { readFileSync } from 'node:fs';
import { Controller, Get, Header, Module, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { formatEther } from 'viem';
import { activeEscrow, bookedSql, escrow } from './appointments.js';
import { AuthModule, CurrentWallet, SessionGuard, sessionCookie } from './auth.js';
import { Database, DatabaseModule } from './database.js';

const deployment = JSON.parse(readFileSync(new URL('../../contracts/abi/base-sepolia.json', import.meta.url), 'utf8'));
const registryAddress = deployment.EHRRegistry.toLowerCase();

export interface ServerActivityLogEntry {
  id: string;
  timestamp: string;
  roleScope: 'PATIENT' | 'DOCTOR' | 'ADMIN';
  category: 'records' | 'access' | 'appointments' | 'governance' | 'account';
  severity: 'success' | 'info' | 'warning' | 'critical';
  action: string;
  title: string;
  adminRedactedTitle: string;
  detail: string;
  adminRedactedDetail: string;
  actorWallet: string;
  actorLabel?: string;
  targetWallet?: string;
  targetLabel?: string;
  resourceId?: string;
  txHash?: string;
  tags: string[];
}

function shortAddr(address: string, chars = 4): string {
  if (!address || address.length < chars * 2 + 4) return address;
  return `${address.slice(0, chars + 2)}…${address.slice(-chars)}`;
}

function safeIsoFromUnixSeconds(seconds: string | number | null | undefined, fallback: string): string {
  const num = Number(seconds);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return new Date(num * 1000).toISOString();
}

function appointmentSeverity(status: string): 'critical' | 'warning' | 'success' {
  if (status === 'DISPUTED') return 'critical';
  if (status === 'CANCELLED') return 'warning';
  return 'success';
}

const anchorSql = `
  SELECT e.tx_hash FROM chain_events e
  WHERE e.chain_id = $2 AND e.contract = $3 AND e.name = 'RecordAdded'
    AND lower(e.data->>'patient') = r.owner_wallet AND lower(e.data->>'author') = r.author_wallet
    AND e.data->>'ciphertextHash' = r.ciphertext_hash
  ORDER BY e.block_number, e.log_index LIMIT 1`;

@ApiTags('Activity logs')
@ApiCookieAuth(sessionCookie)
@Controller('logs')
@UseGuards(SessionGuard)
class LogsController {
  constructor(private readonly db: Database) {}

  @Get()
  @ApiOperation({ summary: 'Read role-scoped activity and audit logs (PHI redacted for admins)' })
  @Header('Cache-Control', 'no-store')
  async list(@CurrentWallet() wallet: string): Promise<ServerActivityLogEntry[]> {
    const profileRes = await this.db.query<{ role: string; status: string; name: string | null }>(
      'SELECT role, status, name FROM users WHERE wallet = $1',
      [wallet],
    );
    const profile = profileRes.rows[0];
    if (!profile) return [];

    const nowIso = new Date().toISOString();
    const entries: ServerActivityLogEntry[] = [];

    if (profile.role === 'PATIENT' && profile.status === 'ACTIVE') {
      const [recordsRes, viewsRes, grantsRes, apptsRes] = await Promise.all([
        this.db.query<{ id: string; category: string; createdAt: string; author: string; txHash: string | null }>(
          `SELECT r.id, r.category, r.created_at AS "createdAt", r.author_wallet AS author,
                  (${anchorSql}) AS "txHash"
           FROM records r WHERE r.owner_wallet = $1 AND r.deleted_at IS NULL
           ORDER BY r.created_at DESC, r.id DESC LIMIT 60`,
          [wallet, deployment.chainId, registryAddress],
        ),
        this.db.query<{ id: string; recordId: string; doctor: string; doctorName: string | null; viewedAt: string }>(
          `SELECT v.id::text AS id, v.record_id AS "recordId", v.doctor_wallet AS doctor,
                  u.name AS "doctorName", v.viewed_at AS "viewedAt"
           FROM record_access_log v LEFT JOIN users u ON u.wallet = v.doctor_wallet
           WHERE v.owner_wallet = $1 ORDER BY v.id DESC LIMIT 60`,
          [wallet],
        ),
        this.db.query<{ name: string; blockNumber: string; txHash: string; logIndex: number; doctor: string; expiresAt: string | null }>(
          `SELECT name, block_number::text AS "blockNumber", tx_hash AS "txHash", log_index AS "logIndex",
                  lower(data->>'doctor') AS doctor, data->>'expiresAt' AS "expiresAt"
           FROM chain_events
           WHERE chain_id = $1 AND contract = $2 AND name IN ('AccessGranted', 'AccessRevoked')
             AND lower(data->>'patient') = $3
           ORDER BY block_number DESC, log_index DESC LIMIT 60`,
          [deployment.chainId, registryAddress, wallet],
        ),
        this.db.query<{ escrow: string; id: string; doctor: string; slotStart: string; amountWei: string; transactionHash: string; status: string }>(
          bookedSql + ` AND lower(b.data->>'patient') = $3 ORDER BY b.block_number DESC, b.log_index DESC LIMIT 60`,
          [...escrow, wallet],
        ),
      ]);

      for (const r of recordsRes.rows) {
        const confirmed = Boolean(r.txHash);
        const byDoctor = r.author.toLowerCase() !== wallet;
        entries.push({
          id: `rec-${r.id}`,
          timestamp: new Date(r.createdAt).toISOString(),
          roleScope: byDoctor ? 'DOCTOR' : 'PATIENT',
          category: 'records',
          severity: confirmed ? 'success' : 'warning',
          action: confirmed ? 'RecordAnchored' : 'RecordUploaded',
          title: confirmed
            ? `Anchored ${r.category} on Base Sepolia`
            : `Uploaded ${r.category} (Pending Anchor)`,
          adminRedactedTitle: `Record Event (${r.category})`,
          detail: `Record ${r.id} (${r.category})`,
          adminRedactedDetail: `Record ${r.id} (${r.category})`,
          actorWallet: r.author,
          actorLabel: byDoctor ? shortAddr(r.author, 5) : profile.name ?? undefined,
          targetWallet: byDoctor ? wallet : undefined,
          resourceId: r.id,
          txHash: r.txHash ?? undefined,
          tags: [],
        });
      }

      for (const v of viewsRes.rows) {
        entries.push({
          id: `view-${v.id}`,
          timestamp: new Date(v.viewedAt).toISOString(),
          roleScope: 'DOCTOR',
          category: 'access',
          severity: 'info',
          action: 'RecordViewed',
          title: `${v.doctorName ?? shortAddr(v.doctor, 5)} viewed record`,
          adminRedactedTitle: 'Clinician Accessed Authorized Record',
          detail: `Authorized read on record ${v.recordId}`,
          adminRedactedDetail: `Authorized read on record ${v.recordId}`,
          actorWallet: v.doctor,
          actorLabel: v.doctorName ?? undefined,
          targetWallet: wallet,
          resourceId: v.recordId,
          tags: [],
        });
      }

      for (const g of grantsRes.rows) {
        const isGrant = g.name === 'AccessGranted';
        entries.push({
          id: `grant-${g.txHash}-${g.logIndex}`,
          timestamp: nowIso,
          roleScope: 'PATIENT',
          category: 'access',
          severity: isGrant ? 'success' : 'warning',
          action: g.name,
          title: isGrant
            ? `Granted Access to ${shortAddr(g.doctor, 5)}`
            : `Revoked Access for ${shortAddr(g.doctor, 5)}`,
          adminRedactedTitle: g.name,
          detail: isGrant && g.expiresAt
            ? `Block #${g.blockNumber} · Expires ${safeIsoFromUnixSeconds(g.expiresAt, g.expiresAt)}`
            : `Block #${g.blockNumber} · Doctor ${shortAddr(g.doctor, 5)}`,
          adminRedactedDetail: `Block #${g.blockNumber} · ${g.name}`,
          actorWallet: wallet,
          actorLabel: profile.name ?? undefined,
          targetWallet: g.doctor,
          txHash: g.txHash,
          tags: [],
        });
      }

      for (const a of apptsRes.rows) {
        const eth = formatEther(BigInt(a.amountWei || '0'));
        entries.push({
          id: `appt-${a.escrow}-${a.id}`,
          timestamp: safeIsoFromUnixSeconds(a.slotStart, nowIso),
          roleScope: 'PATIENT',
          category: 'appointments',
          severity: appointmentSeverity(a.status),
          action: `Appointment${a.status}`,
          title: `Appointment #${a.id} — ${a.status}`,
          adminRedactedTitle: `Escrow Appointment #${a.id} (${a.status})`,
          detail: `${eth} Base Sepolia ETH with ${shortAddr(a.doctor, 5)}`,
          adminRedactedDetail: `${eth} Base Sepolia ETH on escrow ${shortAddr(a.escrow, 4)}`,
          actorWallet: wallet,
          actorLabel: profile.name ?? undefined,
          targetWallet: a.doctor,
          resourceId: `appointment:#${a.id}`,
          txHash: a.transactionHash,
          tags: [],
        });
      }
    } else if (profile.role === 'DOCTOR' && profile.status === 'ACTIVE') {
      const [authoredRes, viewsRes, eventsRes, apptsRes] = await Promise.all([
        this.db.query<{ id: string; owner: string; category: string; createdAt: string; txHash: string | null }>(
          `SELECT r.id, r.owner_wallet AS owner, r.category, r.created_at AS "createdAt",
                  (${anchorSql}) AS "txHash"
           FROM records r WHERE r.author_wallet = $1 AND r.deleted_at IS NULL
           ORDER BY r.created_at DESC, r.id DESC LIMIT 60`,
          [wallet, deployment.chainId, registryAddress],
        ),
        this.db.query<{ id: string; recordId: string; owner: string; viewedAt: string }>(
          `SELECT id::text AS id, record_id AS "recordId", owner_wallet AS owner, viewed_at AS "viewedAt"
           FROM record_access_log WHERE doctor_wallet = $1 ORDER BY id DESC LIMIT 60`,
          [wallet],
        ),
        this.db.query<{ name: string; blockNumber: string; txHash: string; logIndex: number; data: Record<string, string> }>(
          `SELECT name, block_number::text AS "blockNumber", tx_hash AS "txHash", log_index AS "logIndex", data
           FROM chain_events
           WHERE chain_id = $1 AND (
             (contract = $2 AND name IN ('DoctorApplied', 'DoctorVerified', 'DoctorSuspended', 'AccessGranted', 'AccessRevoked')
               AND lower(data->>'doctor') = $3)
             OR (contract = $4 AND name IN ('FeeSet', 'SlotPublished', 'SlotWithdrawn')
               AND lower(data->>'doctor') = $3)
           )
           ORDER BY block_number DESC, log_index DESC LIMIT 60`,
          [deployment.chainId, registryAddress, wallet, activeEscrow],
        ),
        this.db.query<{ escrow: string; id: string; patient: string; slotStart: string; amountWei: string; transactionHash: string; status: string }>(
          bookedSql + ` AND lower(b.data->>'doctor') = $3 ORDER BY b.block_number DESC, b.log_index DESC LIMIT 60`,
          [...escrow, wallet],
        ),
      ]);

      for (const r of authoredRes.rows) {
        const confirmed = Boolean(r.txHash);
        entries.push({
          id: `doc-rec-${r.id}`,
          timestamp: new Date(r.createdAt).toISOString(),
          roleScope: 'DOCTOR',
          category: 'records',
          severity: confirmed ? 'success' : 'warning',
          action: confirmed ? 'ClinicalRecordAnchored' : 'ClinicalRecordUploaded',
          title: `Contributed ${r.category} for ${shortAddr(r.owner, 5)}`,
          adminRedactedTitle: `Clinician Record Event (${r.category})`,
          detail: `Record ${r.id} (${confirmed ? 'Confirmed' : 'Pending anchor'})`,
          adminRedactedDetail: `Record ${r.id}`,
          actorWallet: wallet,
          actorLabel: profile.name ?? undefined,
          targetWallet: r.owner,
          resourceId: r.id,
          txHash: r.txHash ?? undefined,
          tags: [],
        });
      }

      for (const v of viewsRes.rows) {
        entries.push({
          id: `doc-view-${v.id}`,
          timestamp: new Date(v.viewedAt).toISOString(),
          roleScope: 'DOCTOR',
          category: 'access',
          severity: 'info',
          action: 'RecordViewed',
          title: `Accessed patient record ${v.recordId.slice(0, 8)}…`,
          adminRedactedTitle: 'Clinician Accessed Authorized Record',
          detail: `Patient ${shortAddr(v.owner, 5)} · Record ${v.recordId}`,
          adminRedactedDetail: `Record ${v.recordId}`,
          actorWallet: wallet,
          actorLabel: profile.name ?? undefined,
          targetWallet: v.owner,
          resourceId: v.recordId,
          tags: [],
        });
      }

      for (const ev of eventsRes.rows) {
        if (ev.name === 'AccessGranted' || ev.name === 'AccessRevoked') {
          const patientAddr = (ev.data.patient ?? '').toLowerCase();
          entries.push({
            id: `doc-access-${ev.txHash}-${ev.logIndex}`,
            timestamp: nowIso,
            roleScope: 'PATIENT',
            category: 'access',
            severity: ev.name === 'AccessGranted' ? 'success' : 'warning',
            action: ev.name,
            title: ev.name === 'AccessGranted'
              ? `Patient ${shortAddr(patientAddr, 5)} granted access`
              : `Patient ${shortAddr(patientAddr, 5)} revoked access`,
            adminRedactedTitle: ev.name,
            detail: `Block #${ev.blockNumber}`,
            adminRedactedDetail: `Block #${ev.blockNumber}`,
            actorWallet: patientAddr,
            targetWallet: wallet,
            txHash: ev.txHash,
            tags: [],
          });
        } else if (ev.name === 'FeeSet' || ev.name === 'SlotPublished' || ev.name === 'SlotWithdrawn') {
          const detail =
            ev.name === 'FeeSet' && ev.data.amountWei
              ? `Block #${ev.blockNumber} · Fee set to ${formatEther(BigInt(ev.data.amountWei))} ETH`
              : ev.name === 'SlotPublished' && ev.data.slotStart
                ? `Block #${ev.blockNumber} · Slot ${safeIsoFromUnixSeconds(ev.data.slotStart, ev.data.slotStart)}`
                : `Block #${ev.blockNumber}`;
          entries.push({
            id: `doc-sched-${ev.txHash}-${ev.logIndex}`,
            timestamp: ev.name === 'SlotPublished' ? safeIsoFromUnixSeconds(ev.data.slotStart, nowIso) : nowIso,
            roleScope: 'DOCTOR',
            category: 'appointments',
            severity: ev.name === 'SlotWithdrawn' ? 'warning' : 'info',
            action: ev.name,
            title: ev.name === 'FeeSet'
              ? 'Updated consultation fee'
              : ev.name === 'SlotPublished'
                ? 'Published 30-min consultation slot'
                : 'Withdrew consultation slot',
            adminRedactedTitle: ev.name,
            detail,
            adminRedactedDetail: detail,
            actorWallet: wallet,
            actorLabel: profile.name ?? undefined,
            txHash: ev.txHash,
            tags: [],
          });
        } else {
          entries.push({
            id: `doc-life-${ev.txHash}-${ev.logIndex}`,
            timestamp: nowIso,
            roleScope: 'DOCTOR',
            category: 'account',
            severity: ev.name === 'DoctorSuspended' ? 'critical' : 'success',
            action: ev.name,
            title: `${ev.name} on EHRRegistry`,
            adminRedactedTitle: ev.name,
            detail: `Block #${ev.blockNumber}`,
            adminRedactedDetail: `Block #${ev.blockNumber}`,
            actorWallet: wallet,
            actorLabel: profile.name ?? undefined,
            txHash: ev.txHash,
            tags: [],
          });
        }
      }

      for (const a of apptsRes.rows) {
        const eth = formatEther(BigInt(a.amountWei || '0'));
        entries.push({
          id: `doc-appt-${a.escrow}-${a.id}`,
          timestamp: safeIsoFromUnixSeconds(a.slotStart, nowIso),
          roleScope: 'DOCTOR',
          category: 'appointments',
          severity: appointmentSeverity(a.status),
          action: `Appointment${a.status}`,
          title: `Consultation #${a.id} — ${a.status}`,
          adminRedactedTitle: `Escrow Appointment #${a.id} (${a.status})`,
          detail: `${eth} Base Sepolia ETH · Patient ${shortAddr(a.patient, 5)}`,
          adminRedactedDetail: `${eth} Base Sepolia ETH on escrow ${shortAddr(a.escrow, 4)}`,
          actorWallet: wallet,
          actorLabel: profile.name ?? undefined,
          targetWallet: a.patient,
          resourceId: `appointment:#${a.id}`,
          txHash: a.transactionHash,
          tags: [],
        });
      }
    } else if (profile.role === 'ADMIN' && profile.status === 'ACTIVE') {
      const [govRes, apptsRes, registryRes] = await Promise.all([
        this.db.query<{ name: string; blockNumber: string; txHash: string; logIndex: number; doctor: string; doctorName: string | null }>(
          `SELECT e.name, e.block_number::text AS "blockNumber", e.tx_hash AS "txHash", e.log_index AS "logIndex",
                  lower(e.data->>'doctor') AS doctor, u.name AS "doctorName"
           FROM chain_events e
           LEFT JOIN users u ON u.wallet = lower(e.data->>'doctor') AND u.role = 'DOCTOR'
           WHERE e.chain_id = $1 AND e.contract = $2
             AND e.name IN ('DoctorApplied', 'DoctorVerified', 'DoctorSuspended')
           ORDER BY e.block_number DESC, e.log_index DESC LIMIT 60`,
          [deployment.chainId, registryAddress],
        ),
        this.db.query<{ escrow: string; id: string; patient: string; doctor: string; slotStart: string; amountWei: string; transactionHash: string; status: string }>(
          `SELECT * FROM (${bookedSql}) appointments ORDER BY "slotStart"::numeric DESC, id::numeric DESC LIMIT 60`,
          [...escrow],
        ),
        this.db.query<{ name: string; blockNumber: string; txHash: string; logIndex: number; data: Record<string, string> }>(
          `SELECT name, block_number::text AS "blockNumber", tx_hash AS "txHash", log_index AS "logIndex", data
           FROM chain_events
           WHERE chain_id = $1 AND contract = $2
             AND name IN ('AccessGranted', 'AccessRevoked', 'RecordAdded')
           ORDER BY block_number DESC, log_index DESC LIMIT 60`,
          [deployment.chainId, registryAddress],
        ),
      ]);

      for (const ev of govRes.rows) {
        const docDisplay = ev.doctorName ?? shortAddr(ev.doctor, 5);
        const title = `${ev.name} (${docDisplay})`;
        entries.push({
          id: `admin-gov-${ev.txHash}-${ev.logIndex}`,
          timestamp: nowIso,
          roleScope: 'ADMIN',
          category: 'governance',
          severity: ev.name === 'DoctorSuspended' ? 'critical' : ev.name === 'DoctorVerified' ? 'success' : 'info',
          action: ev.name,
          title,
          adminRedactedTitle: title,
          detail: `Block #${ev.blockNumber} · Registry clinician ${shortAddr(ev.doctor, 5)}`,
          adminRedactedDetail: `Block #${ev.blockNumber} · Registry clinician ${shortAddr(ev.doctor, 5)}`,
          actorWallet: wallet,
          actorLabel: profile.name ?? 'Registry Admin',
          targetWallet: ev.doctor,
          targetLabel: docDisplay,
          txHash: ev.txHash,
          tags: ['compliance'],
        });
      }

      for (const a of apptsRes.rows) {
        const eth = formatEther(BigInt(a.amountWei || '0'));
        const isDisputed = a.status === 'DISPUTED';
        const title = isDisputed
          ? `Escrow Dispute #${a.id} (${eth} ETH)`
          : `Escrow Appointment #${a.id} (${a.status})`;
        const detail = `${eth} Base Sepolia ETH on escrow ${shortAddr(a.escrow, 4)} · Doctor ${shortAddr(a.doctor, 5)}`;
        entries.push({
          id: `admin-appt-${a.escrow}-${a.id}`,
          timestamp: safeIsoFromUnixSeconds(a.slotStart, nowIso),
          roleScope: 'PATIENT',
          category: 'appointments',
          severity: appointmentSeverity(a.status),
          action: `Appointment${a.status}`,
          title,
          adminRedactedTitle: title,
          detail,
          adminRedactedDetail: detail,
          actorWallet: a.patient,
          targetWallet: a.doctor,
          resourceId: `appointment:#${a.id}`,
          txHash: a.transactionHash,
          tags: isDisputed ? ['urgent', 'billing'] : ['billing'],
        });
      }

      for (const ev of registryRes.rows) {
        const patientAddr = (ev.data.patient ?? '').toLowerCase();
        if (ev.name === 'RecordAdded') {
          const authorAddr = (ev.data.author ?? patientAddr).toLowerCase();
          entries.push({
            id: `admin-rec-${ev.txHash}-${ev.logIndex}`,
            timestamp: nowIso,
            roleScope: authorAddr === patientAddr ? 'PATIENT' : 'DOCTOR',
            category: 'records',
            severity: 'success',
            action: 'RecordAnchored',
            title: 'Encrypted Record Digest Anchored (PHI Redacted)',
            adminRedactedTitle: 'Encrypted Record Digest Anchored (PHI Redacted)',
            detail: `Block #${ev.blockNumber} · Ciphertext hash anchored on EHRRegistry`,
            adminRedactedDetail: `Block #${ev.blockNumber} · Ciphertext hash anchored on EHRRegistry`,
            actorWallet: authorAddr,
            targetWallet: authorAddr === patientAddr ? undefined : patientAddr,
            txHash: ev.txHash,
            tags: ['audit-ready'],
          });
        } else {
          const doctorAddr = (ev.data.doctor ?? '').toLowerCase();
          entries.push({
            id: `admin-acc-${ev.txHash}-${ev.logIndex}`,
            timestamp: nowIso,
            roleScope: 'PATIENT',
            category: 'access',
            severity: ev.name === 'AccessGranted' ? 'success' : 'warning',
            action: ev.name,
            title: `${ev.name} (PHI Redacted)`,
            adminRedactedTitle: `${ev.name} (PHI Redacted)`,
            detail: `Block #${ev.blockNumber} · Clinician ${shortAddr(doctorAddr, 5)}`,
            adminRedactedDetail: `Block #${ev.blockNumber} · Clinician ${shortAddr(doctorAddr, 5)}`,
            actorWallet: patientAddr,
            targetWallet: doctorAddr,
            txHash: ev.txHash,
            tags: ['compliance'],
          });
        }
      }
    } else {
      // Pending or suspended account: show only own clinician lifecycle events
      const ownEvents = await this.db.query<{ name: string; blockNumber: string; txHash: string; logIndex: number }>(
        `SELECT name, block_number::text AS "blockNumber", tx_hash AS "txHash", log_index AS "logIndex"
         FROM chain_events
         WHERE chain_id = $1 AND contract = $2
           AND name IN ('DoctorApplied', 'DoctorVerified', 'DoctorSuspended')
           AND lower(data->>'doctor') = $3
         ORDER BY block_number DESC, log_index DESC LIMIT 30`,
        [deployment.chainId, registryAddress, wallet],
      );
      for (const ev of ownEvents.rows) {
        entries.push({
          id: `pending-${ev.txHash}-${ev.logIndex}`,
          timestamp: nowIso,
          roleScope: 'DOCTOR',
          category: 'account',
          severity: ev.name === 'DoctorSuspended' ? 'critical' : 'info',
          action: ev.name,
          title: `${ev.name} on EHRRegistry`,
          adminRedactedTitle: ev.name,
          detail: `Block #${ev.blockNumber}`,
          adminRedactedDetail: `Block #${ev.blockNumber}`,
          actorWallet: wallet,
          actorLabel: profile.name ?? undefined,
          txHash: ev.txHash,
          tags: [],
        });
      }
    }

    return entries.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  }
}

@Module({ imports: [AuthModule, DatabaseModule], controllers: [LogsController] })
export class LogsModule {}

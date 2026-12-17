import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import deployment from '../../contracts/abi/base-sepolia.json' with { type: 'json' };
import { createApp } from '../dist/app.js';
import { Database } from '../dist/common/database.js';

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

test('portal telemetry, admin stats, system health, doctor profiles, and RBAC logs enforce auth and redaction', async () => {
  const patientWallet = '0x1111111111111111111111111111111111111111';
  const doctorWallet = '0x2222222222222222222222222222222222222222';
  const adminWallet = '0x3333333333333333333333333333333333333333';
  const revokedPatientWallet = '0x4444444444444444444444444444444444444444';

  const patientToken = 'a'.repeat(64);
  const doctorToken = 'b'.repeat(64);
  const adminToken = 'c'.repeat(64);
  const sessions = new Map([
    [sha256(patientToken), patientWallet],
    [sha256(doctorToken), doctorWallet],
    [sha256(adminToken), adminWallet],
  ]);

  const users = new Map([
    [patientWallet, { wallet: patientWallet, role: 'PATIENT', roleSlug: null, status: 'ACTIVE', name: 'Secret Patient Name', registrationNumber: null, revokedPermissions: [], createdAt: '2026-12-01T00:00:00.000Z' }],
    [doctorWallet, { wallet: doctorWallet, role: 'DOCTOR', roleSlug: null, status: 'ACTIVE', name: 'Dr. Elena Vasquez', registrationNumber: 'MED-2026-00412', revokedPermissions: [], createdAt: '2026-12-02T00:00:00.000Z' }],
    [adminWallet, { wallet: adminWallet, role: 'ADMIN', roleSlug: null, status: 'ACTIVE', name: 'Registry Admin', registrationNumber: null, revokedPermissions: [], createdAt: '2026-12-03T00:00:00.000Z' }],
  ]);
  const platformRoles = new Map([
    ['patient', { slug: 'patient', name: 'Patient', baseRole: 'PATIENT', description: 'Default patient', permissions: ['portal:access', 'appointments:book'], isSystem: true }],
    ['doctor', { slug: 'doctor', name: 'Clinician (Doctor)', baseRole: 'DOCTOR', description: 'Default doctor', permissions: ['portal:access', 'appointments:manage_slots'], isSystem: true }],
    ['admin', { slug: 'admin', name: 'Registry Administrator', baseRole: 'ADMIN', description: 'Default admin', permissions: ['portal:access', 'admin:manage_roles'], isSystem: true }],
  ]);

  let rpcFail = false;
  const rpc = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    if (rpcFail) {
      res.writeHead(503).end();
      return;
    }
    const { id, method, params } = JSON.parse(raw);
    let result;
    if (method === 'eth_chainId') {
      result = '0x14a34';
    } else if (method === 'eth_getBlockByNumber') {
      result = { number: '0x4440000' }; // 71565312
    } else if (method === 'eth_call') {
      const callData = (params?.[0]?.data ?? '').toLowerCase();
      const allowed = callData.includes(patientWallet.slice(2)) && callData.includes(doctorWallet.slice(2));
      result = '0x' + '0'.repeat(63) + (allowed ? '1' : '0');
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ jsonrpc: '2.0', id, result }));
  });
  await new Promise((resolve) => rpc.listen(0, '127.0.0.1', resolve));

  process.env.DATABASE_URL ??= 'postgresql://ehr:ehr@127.0.0.1:5432/ehr';
  process.env.WEB_ORIGIN = 'http://127.0.0.1:3000';
  process.env.BASE_SEPOLIA_RPC_URL = `http://127.0.0.1:${rpc.address().port}`;
  delete process.env.PINATA_JWT;
  delete process.env.PINATA_GATEWAY_URL;

  const app = await createApp();
  const db = app.get(Database);
  const nowSec = Math.floor(Date.now() / 1000);
  const txHash1 = '0x' + '1'.repeat(64);
  const txHash2 = '0x' + '2'.repeat(64);
  const recordId = '00000000-0000-4000-8000-000000000099';
  const vitalsStore = [];
  let auditQuery = null;
  let slotsQuery = null;

  db.query = async (sql, params = []) => {
    const text = String(sql);
    if (text.includes('SELECT wallet FROM "auth_sessions"')) {
      const wallet = sessions.get(params[0]);
      return { rows: wallet ? [{ wallet }] : [], rowCount: wallet ? 1 : 0 };
    }
    if (text.includes('SELECT role FROM "users" WHERE wallet = $1 AND status = $2')) {
      const user = users.get(params[0]);
      return {
        rows: user && user.status === params[1] ? [{ role: user.role }] : [],
        rowCount: user && user.status === params[1] ? 1 : 0,
      };
    }
    if (text.includes('SELECT role, status, name FROM users WHERE wallet = $1')) {
      const user = users.get(params[0]);
      return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
    }
    if (text.includes('r.author_wallet AS author') && text.includes('r.ciphertext_hash AS "ciphertextHash"')) {
      return {
        rows: [
          {
            id: recordId,
            category: 'lab-report',
            createdAt: new Date().toISOString(),
            author: patientWallet,
            ciphertextHash: '0x' + 'a'.repeat(64),
            confirmed: true,
          },
        ],
        rowCount: 1,
      };
    }
    if (text.includes("name = 'AccessGranted'") && text.includes('SELECT DISTINCT lower(data->>\'patient\') AS wallet')) {
      return {
        rows: [{ wallet: patientWallet }, { wallet: revokedPatientWallet }],
        rowCount: 2,
      };
    }
    if (text.includes('WITH granted AS (SELECT unnest($1::text[]) AS wallet)')) {
      return {
        rows: [
          {
            wallet: patientWallet,
            name: 'Secret Patient Name',
            recordCount: 2,
            confirmedCount: 1,
            lastRecordAt: '2026-12-16T10:00:00.000Z',
          },
        ],
        rowCount: 1,
      };
    }
    if (text.includes('SELECT role, status, count(*)::int AS count FROM users GROUP BY role, status')) {
      return {
        rows: [
          { role: 'PATIENT', status: 'ACTIVE', count: 3 },
          { role: 'DOCTOR', status: 'ACTIVE', count: 2 },
          { role: 'DOCTOR', status: 'PENDING', count: 1 },
          { role: 'ADMIN', status: 'ACTIVE', count: 1 },
        ],
        rowCount: 4,
      };
    }
    if (text.includes('SELECT count(*)::int AS total FROM records WHERE deleted_at IS NULL')) {
      return { rows: [{ total: 7 }], rowCount: 1 };
    }
    if (text.includes('SELECT doctor, patient, "slotStart", "amountWei", status FROM (')) {
      return {
        rows: [
          { doctor: doctorWallet, patient: patientWallet, slotStart: String(nowSec - 3600), amountWei: '5000000000000000', status: 'COMPLETED' },
          { doctor: doctorWallet, patient: patientWallet, slotStart: String(nowSec + 3600), amountWei: '8000000000000000', status: 'BOOKED' },
          { doctor: doctorWallet, patient: revokedPatientWallet, slotStart: String(nowSec - 7200), amountWei: '6000000000000000', status: 'DISPUTED' },
        ],
        rowCount: 3,
      };
    }
    if (text.includes('SELECT a.id, a.patient, u.name AS "patientName", a."slotStart", a."amountWei", a.status')) {
      return {
        rows: [
          { id: '1', patient: patientWallet, patientName: 'Secret Patient Name', slotStart: String(nowSec - 3600), amountWei: '5000000000000000', status: 'COMPLETED' },
          { id: '2', patient: patientWallet, patientName: 'Secret Patient Name', slotStart: String(nowSec + 3600), amountWei: '8000000000000000', status: 'BOOKED' },
          { id: '3', patient: revokedPatientWallet, patientName: null, slotStart: String(nowSec - 7200), amountWei: '6000000000000000', status: 'CANCELLED' },
        ],
        rowCount: 3,
      };
    }
    if (text.includes('SELECT slots.data->>\'slotId\' AS "slotId", slots.data->>\'slotStart\' AS "slotStart"') && !text.includes('fee."amountWei"')) {
      return {
        rows: [
          { slotId: '0x' + '6'.repeat(64), slotStart: String(nowSec + 86400) },
          { slotId: '0x' + '7'.repeat(64), slotStart: String(nowSec + 86400 * 2) },
        ],
        rowCount: 2,
      };
    }
    if (text.includes('FROM patient_vitals v')) {
      const owner = params[0];
      const rows = vitalsStore.filter((v) => v.patientWallet === owner);
      return { rows, rowCount: rows.length };
    }
    if (text.includes('INSERT INTO patient_vitals')) {
      const row = {
        id: params[0],
        patientWallet: params[1],
        authorWallet: params[2],
        authorName: users.get(params[2])?.name ?? null,
        recordedAt: params[3],
        systolic: params[4],
        diastolic: params[5],
        heartRate: params[6],
        spo2: params[7],
        temperatureC: params[8],
        weightKg: params[9],
        heightCm: params[10],
        glucoseMgDl: params[11],
        notes: params[12],
      };
      vitalsStore.unshift(row);
      return { rows: [row], rowCount: 1 };
    }
    if (text.includes('DELETE FROM patient_vitals WHERE id = $1')) {
      const idx = vitalsStore.findIndex(
        (v) => v.id === params[0] && (v.patientWallet === params[1] || v.authorWallet === params[1]),
      );
      if (idx === -1) return { rows: [], rowCount: 0 };
      vitalsStore.splice(idx, 1);
      return { rows: [], rowCount: 1 };
    }
    if (text.includes('FROM platform_roles r')) {
      const rows = Array.from(platformRoles.values()).map((r) => ({ ...r, assignedCount: 1 }));
      return { rows, rowCount: rows.length };
    }
    if (text.includes('INSERT INTO platform_roles')) {
      const [slug, name, baseRole, description, permissions] = params;
      if (platformRoles.has(slug)) return { rows: [], rowCount: 0 };
      const created = { slug, name, baseRole, description, permissions, isSystem: false };
      platformRoles.set(slug, created);
      return { rows: [created], rowCount: 1 };
    }
    if (text.includes('SELECT slug, is_system AS "isSystem" FROM platform_roles WHERE slug = $1')) {
      const found = platformRoles.get(params[0]);
      return { rows: found ? [{ slug: found.slug, isSystem: found.isSystem }] : [], rowCount: found ? 1 : 0 };
    }
    if (text.includes('SELECT slug, base_role AS "baseRole" FROM platform_roles WHERE slug = $1')) {
      const found = platformRoles.get(params[0]);
      return { rows: found ? [{ slug: found.slug, baseRole: found.baseRole }] : [], rowCount: found ? 1 : 0 };
    }
    if (text.includes('UPDATE platform_roles')) {
      const [slug, name, hasDesc, desc, permissions] = params;
      const found = platformRoles.get(slug);
      if (!found) return { rows: [], rowCount: 0 };
      if (name) found.name = name;
      if (hasDesc) found.description = desc;
      if (permissions) found.permissions = permissions;
      return { rows: [found], rowCount: 1 };
    }
    if (text.includes('UPDATE users SET role_slug = NULL')) {
      for (const u of users.values()) {
        if (u.roleSlug === params[0]) u.roleSlug = null;
      }
      return { rows: [], rowCount: 0 };
    }
    if (text.includes('DELETE FROM platform_roles WHERE slug = $1')) {
      const existed = platformRoles.delete(params[0]);
      return { rows: [], rowCount: existed ? 1 : 0 };
    }
    if (text.includes('CASE WHEN u.role = \'PATIENT\' THEN NULL ELSE u.name END AS name')) {
      const rows = Array.from(users.values()).map((u) => ({
        wallet: u.wallet,
        role: u.role,
        roleSlug: u.roleSlug,
        name: u.role === 'PATIENT' ? null : u.name,
        registrationNumber: u.registrationNumber,
        status: u.status,
        revokedPermissions: u.revokedPermissions,
        activeSessions: Array.from(sessions.values()).filter((w) => w === u.wallet).length,
        createdAt: u.createdAt,
      }));
      return { rows, rowCount: rows.length };
    }
    if (text.includes('INSERT INTO users (id, wallet, role, role_slug')) {
      const [wallet, role, roleSlug, name, reg, status] = params;
      if (users.has(wallet)) return { rows: [], rowCount: 0 };
      const created = {
        wallet,
        role,
        roleSlug,
        name,
        registrationNumber: reg,
        status,
        revokedPermissions: [],
        activeSessions: 0,
        createdAt: new Date().toISOString(),
      };
      users.set(wallet, created);
      return {
        rows: [{ ...created, name: role === 'PATIENT' ? null : name }],
        rowCount: 1,
      };
    }
    if (text.includes('SELECT wallet, role, role_slug AS "roleSlug", status')) {
      const found = users.get(params[0]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    if (text.includes("SELECT count(*)::int AS count FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'")) {
      const count = Array.from(users.values()).filter((u) => u.role === 'ADMIN' && u.status === 'ACTIVE').length;
      return { rows: [{ count }], rowCount: 1 };
    }
    if (text.includes('UPDATE users') && text.includes('revoked_permissions = $5::text[]')) {
      const [wallet, role, roleSlug, status, revokedPermissions] = params;
      const found = users.get(wallet);
      if (!found) return { rows: [], rowCount: 0 };
      found.role = role;
      found.roleSlug = roleSlug;
      found.status = status;
      found.revokedPermissions = revokedPermissions;
      return {
        rows: [{ ...found, name: found.role === 'PATIENT' ? null : found.name }],
        rowCount: 1,
      };
    }
    if (text.includes('DELETE FROM "auth_sessions" WHERE wallet = $1')) {
      let count = 0;
      for (const [k, v] of sessions.entries()) {
        if (v === params[0]) {
          sessions.delete(k);
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }
    if (text.includes('AS "openSlots"')) {
      return { rows: [{ doctor: doctorWallet, openSlots: 4 }], rowCount: 1 };
    }
    if (text.includes('AS "feeWei"')) {
      return { rows: [{ doctor: doctorWallet, feeWei: '5000000000000000' }], rowCount: 1 };
    }
    if (text.includes('SELECT * FROM (') && text.includes('ORDER BY "slotStart"::numeric DESC')) {
      return {
        rows: [
          {
            escrow: deployment.ConsultationEscrow.toLowerCase(),
            id: '1',
            patient: patientWallet,
            doctor: doctorWallet,
            slotId: '0x' + '5'.repeat(64),
            slotStart: String(nowSec),
            amountWei: '5000000000000000',
            transactionHash: txHash1,
            status: 'DISPUTED',
          },
        ],
        rowCount: 1,
      };
    }
    if (text.includes('SELECT contract, last_block FROM indexer_state')) {
      return {
        rows: [
          { contract: deployment.EHRRegistry.toLowerCase(), last_block: '71565300' },
          { contract: deployment.ConsultationEscrow.toLowerCase(), last_block: '71565290' },
          { contract: deployment.legacyEscrows[0].address.toLowerCase(), last_block: '71565310' },
        ],
        rowCount: 3,
      };
    }
    if (text.includes("e.name IN ('DoctorApplied', 'DoctorVerified', 'DoctorSuspended')")) {
      return {
        rows: [
          {
            name: 'DoctorVerified',
            blockNumber: '71565200',
            txHash: txHash2,
            logIndex: 0,
            doctor: doctorWallet,
            doctorName: 'Dr. Elena Vasquez',
          },
        ],
        rowCount: 1,
      };
    }
    if (text.includes("name IN ('AccessGranted', 'AccessRevoked', 'RecordAdded')")) {
      return {
        rows: [
          {
            name: 'RecordAdded',
            blockNumber: '71565205',
            txHash: txHash2,
            logIndex: 1,
            data: { patient: patientWallet, author: patientWallet },
          },
        ],
        rowCount: 1,
      };
    }
    if (text.includes('FROM records r WHERE r.owner_wallet = $1 AND r.deleted_at IS NULL')) {
      return {
        rows: [
          {
            id: recordId,
            category: 'lab-report',
            createdAt: '2026-12-16T09:00:00.000Z',
            author: patientWallet,
            txHash: txHash1,
          },
        ],
        rowCount: 1,
      };
    }
    if (text.includes('SELECT name AS action, data->>\'doctor\' AS doctor, tx_hash AS "transactionHash"')) {
      auditQuery = { sql: text, params };
      return {
        rows: [{ action: 'DoctorVerified', doctor: doctorWallet, transactionHash: txHash2 }],
        rowCount: 1,
      };
    }
    if (text.includes('SELECT slots.data->>\'slotId\' AS "slotId"')) {
      slotsQuery = { sql: text, params };
      return { rows: [], rowCount: 0 };
    }
    return { rows: [], rowCount: 0 };
  };

  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. OpenAPI documents the new routes and security headers are applied
    const docsRes = await fetch(`${baseUrl}/docs-json`);
    assert.equal(docsRes.status, 200);
    assert.equal(docsRes.headers.get('x-powered-by'), null);
    assert.equal(docsRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(docsRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(docsRes.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(docsRes.headers.get('x-permitted-cross-domain-policies'), 'none');
    const spec = await docsRes.json();
    assert.ok(spec.paths['/logs']?.get);
    assert.ok(spec.paths['/admin/stats']?.get);
    assert.ok(spec.paths['/admin/appointments']?.get);
    assert.ok(spec.paths['/admin/system']?.get);
    assert.ok(spec.paths['/doctor/patients/profiles']?.get);
    assert.ok(spec.paths['/doctor/insights']?.get);
    assert.ok(spec.paths['/vitals']?.get);
    assert.ok(spec.paths['/vitals']?.post);
    assert.ok(spec.paths['/admin/roles']?.get);
    assert.ok(spec.paths['/admin/roles']?.post);
    assert.ok(spec.paths['/admin/accounts']?.get);
    assert.ok(spec.paths['/admin/accounts']?.post);

    // 2. GET /records includes author wallet and Cache-Control: no-store
    const recsRes = await fetch(`${baseUrl}/records`, {
      headers: { cookie: `ehr_session=${patientToken}` },
    });
    assert.equal(recsRes.status, 200);
    assert.equal(recsRes.headers.get('cache-control'), 'no-store');
    const recs = await recsRes.json();
    assert.equal(recs[0].author, patientWallet);

    // 3. GET /doctor/patients/profiles enforces role + live grant + RPC fail-closed
    assert.equal(
      (await fetch(`${baseUrl}/doctor/patients/profiles`, { headers: { cookie: `ehr_session=${patientToken}` } })).status,
      403,
    );
    const profilesRes = await fetch(`${baseUrl}/doctor/patients/profiles`, {
      headers: { cookie: `ehr_session=${doctorToken}` },
    });
    assert.equal(profilesRes.status, 200);
    const profiles = await profilesRes.json();
    assert.equal(profiles.patients.length, 1);
    assert.equal(profiles.patients[0].wallet, patientWallet);
    assert.equal(profiles.patients[0].name, 'Secret Patient Name');
    assert.equal(profiles.patients[0].recordCount, 2);

    rpcFail = true;
    assert.equal(
      (await fetch(`${baseUrl}/doctor/patients/profiles`, { headers: { cookie: `ehr_session=${doctorToken}` } })).status,
      503,
    );
    rpcFail = false;

    // 4. GET /admin/stats & GET /admin/appointments enforce ADMIN role and return live aggregates
    assert.equal(
      (await fetch(`${baseUrl}/admin/stats`, { headers: { cookie: `ehr_session=${doctorToken}` } })).status,
      403,
    );
    const statsRes = await fetch(`${baseUrl}/admin/stats`, {
      headers: { cookie: `ehr_session=${adminToken}` },
    });
    assert.equal(statsRes.status, 200);
    const stats = await statsRes.json();
    assert.equal(stats.totals.users, 7);
    assert.equal(stats.totals.recordsStored, 7);
    assert.equal(stats.totals.appointmentsTotal, 3);
    assert.equal(stats.totals.openDisputes, 1);
    assert.equal(stats.totals.escrowVolumeWei, '5000000000000000');
    assert.equal(stats.dailyAppointments.length, 14);
    assert.equal(stats.doctorMetrics[0].openSlots, 4);
    assert.equal(stats.doctorMetrics[0].bookedAppointments, 1);
    assert.equal(stats.doctorMetrics[0].disputedAppointments, 1);
    assert.equal(stats.doctorMetrics[0].uniquePatients, 2);

    const allApptsRes = await fetch(`${baseUrl}/admin/appointments`, {
      headers: { cookie: `ehr_session=${adminToken}` },
    });
    assert.equal(allApptsRes.status, 200);
    assert.equal((await allApptsRes.json()).length, 1);

    // 5. GET /admin/system enforces ADMIN role and reports per-contract lag
    assert.equal(
      (await fetch(`${baseUrl}/admin/system`, { headers: { cookie: `ehr_session=${patientToken}` } })).status,
      403,
    );
    const sysRes = await fetch(`${baseUrl}/admin/system`, {
      headers: { cookie: `ehr_session=${adminToken}` },
    });
    assert.equal(sysRes.status, 200);
    const sys = await sysRes.json();
    assert.equal(sys.chainId, 84532);
    assert.equal(sys.finalizedBlock, '71565312');
    assert.equal(sys.lagBlocks, '22');
    assert.equal(sys.services.indexer, 'up');
    assert.equal(sys.contracts.length, 3);

    // 6. GET /logs enforces session auth, role scoping, and strict ADMIN PHI redaction
    assert.equal((await fetch(`${baseUrl}/logs`)).status, 401);

    const patientLogsRes = await fetch(`${baseUrl}/logs`, {
      headers: { cookie: `ehr_session=${patientToken}` },
    });
    assert.equal(patientLogsRes.status, 200);
    const patientLogs = await patientLogsRes.json();
    assert.ok(patientLogs.some((e) => e.action === 'RecordAnchored' && e.resourceId === recordId));

    const adminLogsRes = await fetch(`${baseUrl}/logs`, {
      headers: { cookie: `ehr_session=${adminToken}` },
    });
    assert.equal(adminLogsRes.status, 200);
    const adminLogs = await adminLogsRes.json();
    assert.ok(adminLogs.some((e) => e.action === 'DoctorVerified'));
    assert.ok(adminLogs.some((e) => e.action === 'AppointmentDISPUTED'));
    assert.ok(adminLogs.some((e) => e.action === 'RecordAnchored'));
    assert.equal(
      JSON.stringify(adminLogs).includes('Secret Patient Name'),
      false,
      'Admin logs must never leak patient names (PHI redaction)',
    );

    // 7. GET /admin/audit scopes to Base Sepolia chain_id and EHRRegistry contract
    const auditRes = await fetch(`${baseUrl}/admin/audit`, {
      headers: { cookie: `ehr_session=${adminToken}` },
    });
    assert.equal(auditRes.status, 200);
    assert.equal((await auditRes.json()).length, 1);
    assert.ok(auditQuery);
    assert.ok(auditQuery.sql.includes('WHERE chain_id = $1 AND contract = $2'));
    assert.deepEqual(auditQuery.params, [deployment.chainId, deployment.EHRRegistry.toLowerCase()]);

    // 8. GET /slots filters out suspended doctors by both profile status and registry events
    const slotsRes = await fetch(`${baseUrl}/slots?doctor=${doctorWallet}`, {
      headers: { cookie: `ehr_session=${patientToken}` },
    });
    assert.equal(slotsRes.status, 200);
    assert.ok(slotsQuery);
    assert.ok(slotsQuery.sql.includes("u.status = 'SUSPENDED'"));
    assert.ok(slotsQuery.sql.includes("IS DISTINCT FROM 'DoctorSuspended'"));
    assert.deepEqual(slotsQuery.params, [
      deployment.chainId,
      deployment.ConsultationEscrow.toLowerCase(),
      doctorWallet,
      deployment.EHRRegistry.toLowerCase(),
    ]);

    // 9. GET /doctor/insights enforces DOCTOR role and computes trends, top patients, and weekly schedule
    assert.equal(
      (await fetch(`${baseUrl}/doctor/insights`, { headers: { cookie: `ehr_session=${patientToken}` } })).status,
      403,
    );
    const insightsRes = await fetch(`${baseUrl}/doctor/insights`, {
      headers: { cookie: `ehr_session=${doctorToken}` },
    });
    assert.equal(insightsRes.status, 200);
    const insights = await insightsRes.json();
    assert.equal(insights.totals.totalAppointments, 3);
    assert.equal(insights.totals.booked, 1);
    assert.equal(insights.totals.completed, 1);
    assert.equal(insights.totals.cancelled, 1);
    assert.equal(insights.totals.openSlots, 2);
    assert.equal(insights.totals.uniquePatients, 2);
    assert.equal(insights.monthlyTrend.length, 6);
    assert.equal(insights.weeklySchedule.length, 7);
    assert.equal(insights.topPatients[0].wallet, patientWallet);
    assert.equal(insights.topPatients[0].appointments, 2);

    // 10. /vitals enforces role, CSRF origin, range validation, live grant checks, and BMI computation
    assert.equal(
      (await fetch(`${baseUrl}/vitals`, { headers: { cookie: `ehr_session=${adminToken}` } })).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/vitals`, {
          method: 'POST',
          headers: {
            cookie: `ehr_session=${patientToken}`,
            origin: 'https://evil.example',
            'content-type': 'application/json',
          },
          body: JSON.stringify({ heartRate: 72 }),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/vitals`, {
          method: 'POST',
          headers: {
            cookie: `ehr_session=${patientToken}`,
            origin: 'http://127.0.0.1:3000',
            'content-type': 'application/json',
          },
          body: JSON.stringify({ systolic: 90, diastolic: 120 }),
        })
      ).status,
      400,
    );
    const createVitalRes = await fetch(`${baseUrl}/vitals`, {
      method: 'POST',
      headers: {
        cookie: `ehr_session=${patientToken}`,
        origin: 'http://127.0.0.1:3000',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        systolic: 118,
        diastolic: 76,
        heartRate: 66,
        spo2: 99,
        temperatureC: 36.7,
        weightKg: 72,
        heightCm: 175,
        glucoseMgDl: 92,
        notes: 'Morning check',
      }),
    });
    assert.equal(createVitalRes.status, 201);
    const createdVital = await createVitalRes.json();
    assert.equal(createdVital.bmi, 23.5);

    const grantedDocVitals = await fetch(`${baseUrl}/vitals?patient=${patientWallet}`, {
      headers: { cookie: `ehr_session=${doctorToken}` },
    });
    assert.equal(grantedDocVitals.status, 200);
    const vitalsPayload = await grantedDocVitals.json();
    assert.equal(vitalsPayload.summary.systolic, 118);
    assert.equal(vitalsPayload.summary.bmi, 23.5);

    const revokedDocVitals = await fetch(`${baseUrl}/vitals?patient=${revokedPatientWallet}`, {
      headers: { cookie: `ehr_session=${doctorToken}` },
    });
    assert.equal(revokedDocVitals.status, 403);

    const delVitalRes = await fetch(`${baseUrl}/vitals/${createdVital.id}`, {
      method: 'DELETE',
      headers: {
        cookie: `ehr_session=${patientToken}`,
        origin: 'http://127.0.0.1:3000',
      },
    });
    assert.equal(delVitalRes.status, 200);
    assert.deepEqual(await delVitalRes.json(), { deleted: true });

    // 11. Admin platform roles & account access control (with PHI redaction, self-lockout guard, and session revocation)
    assert.equal(
      (await fetch(`${baseUrl}/admin/roles`, { headers: { cookie: `ehr_session=${doctorToken}` } })).status,
      403,
    );
    const rolesRes = await fetch(`${baseUrl}/admin/roles`, {
      headers: { cookie: `ehr_session=${adminToken}` },
    });
    assert.equal(rolesRes.status, 200);
    const rolesPayload = await rolesRes.json();
    assert.ok(rolesPayload.permissionsCatalog.length >= 9);
    assert.equal(rolesPayload.roles.length, 3);

    const createRoleRes = await fetch(`${baseUrl}/admin/roles`, {
      method: 'POST',
      headers: {
        cookie: `ehr_session=${adminToken}`,
        origin: 'http://127.0.0.1:3000',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Escrow Auditor',
        baseRole: 'ADMIN',
        description: 'Reviews disputes without managing roles',
        permissions: ['portal:access', 'admin:resolve_disputes'],
      }),
    });
    assert.equal(createRoleRes.status, 201);
    const createdRole = await createRoleRes.json();
    assert.equal(createdRole.slug, 'escrow-auditor');

    // Built-in system role cannot be deleted
    assert.equal(
      (
        await fetch(`${baseUrl}/admin/roles/admin`, {
          method: 'DELETE',
          headers: { cookie: `ehr_session=${adminToken}`, origin: 'http://127.0.0.1:3000' },
        })
      ).status,
      400,
    );

    // Accounts list must never expose patient names
    const accountsRes = await fetch(`${baseUrl}/admin/accounts`, {
      headers: { cookie: `ehr_session=${adminToken}` },
    });
    assert.equal(accountsRes.status, 200);
    const accountsList = await accountsRes.json();
    assert.equal(JSON.stringify(accountsList).includes('Secret Patient Name'), false);

    // Provision a new account assigned to the custom role
    const newWallet = '0x5555555555555555555555555555555555555555';
    const addAcctRes = await fetch(`${baseUrl}/admin/accounts`, {
      method: 'POST',
      headers: {
        cookie: `ehr_session=${adminToken}`,
        origin: 'http://127.0.0.1:3000',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        wallet: newWallet,
        roleSlug: 'escrow-auditor',
        name: 'Audit Officer',
      }),
    });
    assert.equal(addAcctRes.status, 201);
    assert.equal((await addAcctRes.json()).role, 'ADMIN');

    // Admin cannot suspend themselves
    assert.equal(
      (
        await fetch(`${baseUrl}/admin/accounts/${adminWallet}`, {
          method: 'PATCH',
          headers: {
            cookie: `ehr_session=${adminToken}`,
            origin: 'http://127.0.0.1:3000',
            'content-type': 'application/json',
          },
          body: JSON.stringify({ status: 'SUSPENDED' }),
        })
      ).status,
      400,
    );

    // Suspending a patient account immediately revokes their active session
    const suspendPatRes = await fetch(`${baseUrl}/admin/accounts/${patientWallet}`, {
      method: 'PATCH',
      headers: {
        cookie: `ehr_session=${adminToken}`,
        origin: 'http://127.0.0.1:3000',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ status: 'SUSPENDED', revokedPermissions: ['portal:access'] }),
    });
    assert.equal(suspendPatRes.status, 200);
    const suspendedPat = await suspendPatRes.json();
    assert.equal(suspendedPat.status, 'SUSPENDED');
    assert.equal(suspendedPat.revokedSessions, 1);

    // Custom role deletion works and clears assigned roleSlug
    const delRoleRes = await fetch(`${baseUrl}/admin/roles/escrow-auditor`, {
      method: 'DELETE',
      headers: { cookie: `ehr_session=${adminToken}`, origin: 'http://127.0.0.1:3000' },
    });
    assert.equal(delRoleRes.status, 200);
  } finally {
    await app.close();
    rpc.closeAllConnections();
    rpc.close();
  }
});

test('production mode disables Swagger docs by default while keeping security headers', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevOrigin = process.env.WEB_ORIGIN;
  const prevSwagger = process.env.ENABLE_SWAGGER;

  process.env.DATABASE_URL ??= 'postgresql://ehr:ehr@127.0.0.1:5432/ehr';
  process.env.NODE_ENV = 'production';
  process.env.WEB_ORIGIN = 'https://ehr.example.test';
  delete process.env.ENABLE_SWAGGER;

  const app = await createApp();
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const rootRes = await fetch(`${baseUrl}/`);
    assert.equal(rootRes.status, 200);
    assert.equal(rootRes.headers.get('x-powered-by'), null);
    assert.equal(rootRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(rootRes.headers.get('x-frame-options'), 'DENY');

    assert.equal((await fetch(`${baseUrl}/docs-json`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/docs`)).status, 404);
  } finally {
    await app.close();
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevOrigin === undefined) delete process.env.WEB_ORIGIN;
    else process.env.WEB_ORIGIN = prevOrigin;
    if (prevSwagger === undefined) delete process.env.ENABLE_SWAGGER;
    else process.env.ENABLE_SWAGGER = prevSwagger;
  }
});

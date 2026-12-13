import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { env, execPath } from 'node:process';
import { setTimeout } from 'node:timers/promises';
import { test } from 'node:test';
import { Pool } from 'pg';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

test('wallet challenges expire, are single-use, and are bound to the browser and SIWE fields', async () => {
  const origin = 'http://127.0.0.1:3000';
  const api = 'http://127.0.0.1:33001';
  let granted = false;
  let rpcAvailable = true;
  const rpc = createServer(async (req, res) => {
    let payload = '';
    for await (const chunk of req) payload += chunk;
    const { id, method } = JSON.parse(payload);
    if (!rpcAvailable) {
      res.writeHead(503).end();
      return;
    }
    const result = method === 'eth_chainId' ? '0x14a34' : '0x' + '0'.repeat(63) + Number(granted);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ jsonrpc: '2.0', id, result }));
  });
  await new Promise((resolve) => rpc.listen(0, '127.0.0.1', resolve));
  const server = spawn(execPath, ['dist/main.js'], {
    env: { ...env, NODE_ENV: 'test', WEB_ORIGIN: origin, API_PORT: '33001',
      BASE_SEPOLIA_RPC_URL: 'http://127.0.0.1:' + rpc.address().port },
    stdio: 'ignore',
  });
  const db = new Pool({ connectionString: env.DATABASE_URL });
  const wallet = privateKeyToAccount(generatePrivateKey());
  const patient = privateKeyToAccount(generatePrivateKey());
  const recordId = randomUUID();
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        if ((await fetch(api)).ok) break;
      } catch {
        if (attempt >= 100 || server.exitCode !== null) throw new Error('API did not start');
      }
      await setTimeout(100);
    }

    const docs = await fetch(api + '/docs-json');
    assert.equal(docs.status, 200);
    const spec = await docs.json();
    assert.equal(spec.components.securitySchemes.ehr_session.in, 'cookie');
    assert.equal(spec.paths['/auth/nonce'].get.parameters[0].name, 'wallet');
    assert.deepEqual(spec.paths['/me'].patch.security, [{ ehr_session: [] }]);

    async function nonce(account = wallet) {
      const response = await fetch(api + '/auth/nonce?wallet=' + account.address);
      assert.equal(response.status, 200);
      const { message } = await response.json();
      assert.equal(response.headers.get('cache-control'), 'no-store');
      return { message, cookie: response.headers.getSetCookie()[0].split(';')[0] };
    }

    async function verify(cookie, message, requestOrigin = origin, signer = wallet) {
      const signature = await signer.signMessage({ message });
      return fetch(api + '/auth/verify', {
        method: 'POST',
        headers: { origin: requestOrigin, cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ message, signature }),
      });
    }

    const { message, cookie } = await nonce();
    assert.equal((await verify('', message)).status, 401);
    assert.equal((await verify(cookie, message, 'http://other.invalid')).status, 403);
    assert.equal((await verify(cookie, message.replace('Chain ID: 84532', 'Chain ID: 1'))).status, 401);
    assert.equal((await verify(cookie, message.replace('127.0.0.1:3000', 'other.invalid'))).status, 401);
    assert.equal((await verify(cookie, message, origin, privateKeyToAccount(generatePrivateKey()))).status, 401);

    const attempts = await Promise.all([verify(cookie, message), verify(cookie, message)]);
    assert.deepEqual(attempts.map((response) => response.status).sort(), [201, 401]);
    const success = attempts.find((response) => response.ok);
    assert.equal((await success.json()).wallet, wallet.address.toLowerCase());
    const sessionHeader = success.headers.getSetCookie().find((header) => header.startsWith('ehr_session='));
    assert.match(sessionHeader, /HttpOnly/i);
    const sessionCookie = sessionHeader.split(';')[0];
    const profile = (body, cookie = sessionCookie) => fetch(api + '/me', {
      method: 'PATCH',
      headers: { origin, cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal((await fetch(api + '/me')).status, 401);
    const firstRead = await fetch(api + '/me', { headers: { cookie: sessionCookie } });
    assert.equal((await firstRead.json()).profile, null);
    assert.equal((await profile({ role: 'ADMIN', name: 'Admin' })).status, 403);
    assert.equal((await profile({ role: 'DOCTOR', name: 'Doctor', status: 'ACTIVE' })).status, 403);
    assert.equal((await profile({ role: 'DOCTOR', name: 'Doctor' })).status, 400);
    const doctorProfile = await profile({ role: 'DOCTOR', name: 'Doctor', registrationNumber: 'REG-123' });
    assert.equal(doctorProfile.status, 200);
    assert.equal((await doctorProfile.json()).status, 'PENDING');
    assert.equal((await profile({ role: 'PATIENT', name: 'Changed' })).status, 409);
    assert.equal((await profile({ name: 'Updated doctor' })).status, 200);
    const updated = await fetch(api + '/me', { headers: { cookie: sessionCookie } });
    assert.equal((await updated.json()).profile.name, 'Updated doctor');

    const patientNonce = await nonce(patient);
    const patientLogin = await verify(patientNonce.cookie, patientNonce.message, origin, patient);
    const patientCookie = patientLogin.headers.getSetCookie().find((header) => header.startsWith('ehr_session=')).split(';')[0];
    const patientProfile = await profile({ role: 'PATIENT', name: 'Patient' }, patientCookie);
    assert.equal(patientProfile.status, 200);
    assert.equal((await patientProfile.json()).status, 'ACTIVE');
    assert.equal((await profile({ wallet: wallet.address, name: 'Other wallet' }, patientCookie)).status, 403);
    assert.equal((await fetch(api + '/records')).status, 401);
    assert.equal((await fetch(api + '/records', { headers: { cookie: sessionCookie } })).status, 403);
    await db.query(
      'INSERT INTO records (id, owner_wallet, author_wallet, category, ciphertext_hash, iv) VALUES ($1, $2, $2, $3, $4, $5)',
      [recordId, patient.address.toLowerCase(), 'synthetic', '0x' + '1'.repeat(64), '0x' + '2'.repeat(24)],
    );
    await db.query(
      'INSERT INTO record_keys (record_id, recipient, wrapped_key, ephemeral_public_key, iv) VALUES ($1, $2, $3, $4, $5)',
      [recordId, patient.address.toLowerCase(), '0x' + '3'.repeat(96), '0x' + '4'.repeat(64), '0x' + '5'.repeat(24)],
    );
    const ownerHeaders = { cookie: patientCookie, origin };
    assert.equal((await fetch(api + '/access-history')).status, 401);
    const history = await fetch(api + '/access-history', { headers: ownerHeaders });
    assert.equal(history.status, 200);
    assert.deepEqual(await history.json(), { grants: [], views: [] });
    const list = await fetch(api + '/records', { headers: ownerHeaders });
    assert.equal(list.status, 200);
    assert.equal((await list.json())[0].confirmed, false);
    assert.equal((await fetch(api + '/records/' + recordId, { headers: ownerHeaders })).status, 404);
    await db.query('UPDATE users SET status = $1 WHERE wallet = $2', ['ACTIVE', wallet.address.toLowerCase()]);
    const patients = await fetch(api + '/doctor/patients', { headers: { cookie: sessionCookie } });
    assert.equal(patients.status, 200);
    assert.deepEqual(await patients.json(), { patients: [], nextCursor: null });
    assert.equal((await fetch(api + '/doctor/patients', { headers: ownerHeaders })).status, 403);
    const doctorRead = () => fetch(api + '/records/' + recordId + '?patient=' + patient.address,
      { headers: { cookie: sessionCookie } });
    assert.equal((await doctorRead()).status, 403);
    rpcAvailable = false;
    assert.equal((await doctorRead()).status, 503);
    rpcAvailable = true;
    granted = true;
    const share = await fetch(api + '/records/' + recordId + '/keys/' + wallet.address, {
      method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({
        wrappedKey: '0x' + '6'.repeat(96), ephemeralPublicKey: '0x' + '7'.repeat(64), iv: '0x' + '8'.repeat(24),
      }),
    });
    assert.equal(share.status, 201);
    assert.equal((await doctorRead()).status, 404);
    const removeKeys = () => fetch(api + '/records/keys/' + wallet.address, { method: 'DELETE', headers: ownerHeaders });
    assert.equal((await removeKeys()).status, 409);
    granted = false;
    assert.equal((await doctorRead()).status, 403);
    assert.equal((await removeKeys()).status, 200);
    assert.equal((await db.query('SELECT 1 FROM record_keys WHERE record_id = $1', [recordId])).rowCount, 1);
    assert.equal((await fetch(api + '/records/' + recordId, { method: 'DELETE', headers: ownerHeaders })).status, 200);
    assert.equal((await db.query('SELECT 1 FROM record_keys WHERE record_id = $1', [recordId])).rowCount, 0);
    const digest = createHash('sha256').update(sessionCookie.slice('ehr_session='.length)).digest('hex');
    const stored = () => db.query('SELECT 1 FROM "auth_sessions" WHERE "digest" = $1', [digest]);
    assert.equal((await stored()).rowCount, 1);
    const logout = await fetch(api + '/auth/logout', { method: 'POST', headers: { origin, cookie: sessionCookie } });
    assert.equal(logout.status, 201);
    assert.equal((await stored()).rowCount, 0);
    assert.equal((await fetch(api + '/me', { headers: { cookie: sessionCookie } })).status, 401);

    const expired = await nonce();
    await db.query('UPDATE "auth_challenges" SET "expires_at" = now() WHERE wallet = $1', [wallet.address.toLowerCase()]);
    assert.equal((await verify(expired.cookie, expired.message)).status, 401);
  } finally {
    server.kill();
    rpc.closeAllConnections();
    rpc.close();
    const wallets = [wallet.address.toLowerCase(), patient.address.toLowerCase()];
    try {
      await db.query('DELETE FROM records WHERE id = $1', [recordId]);
      await db.query('DELETE FROM "users" WHERE wallet = ANY($1::text[])', [wallets]);
      await db.query('DELETE FROM "auth_sessions" WHERE wallet = ANY($1::text[])', [wallets]);
      await db.query('DELETE FROM "auth_challenges" WHERE wallet = ANY($1::text[])', [wallets]);
    } finally {
      await db.end();
    }
  }
});

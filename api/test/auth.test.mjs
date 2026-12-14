import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { env, execPath } from 'node:process';
import { setTimeout } from 'node:timers/promises';
import { test } from 'node:test';
import deployment from '../../contracts/abi/base-sepolia.json' with { type: 'json' };
import { deriveWalletKey, walletKeyMessage, encryptRecord, wrapRecordKey, unwrapRecordKey, decryptRecord } from '../../web/lib/record-crypto.ts';
import { Pool } from 'pg';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

test('wallet sessions enforce profile and grant checks throughout the encrypted record lifecycle', async () => {
  const origin = 'http://127.0.0.1:3000';
  const api = 'http://127.0.0.1:33001';
  const wallet = privateKeyToAccount(generatePrivateKey());
  const patient = privateKeyToAccount(generatePrivateKey());
  const otherDoctor = privateKeyToAccount(generatePrivateKey());
  let granted = false;
  let rpcAvailable = true;
  const rpc = createServer(async (req, res) => {
    let payload = '';
    for await (const chunk of req) payload += chunk;
    const { id, method, params } = JSON.parse(payload);
    if (!rpcAvailable) {
      res.writeHead(503).end();
      return;
    }
    if (method === 'eth_getBlockByNumber') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { number: '0x1' } }));
      return;
    }
    const result = method === 'eth_chainId' ? '0x14a34' : '0x' + '0'.repeat(63) + Number(granted && params[0].data.toLowerCase().endsWith(wallet.address.slice(2).toLowerCase()));
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ jsonrpc: '2.0', id, result }));
  });
  await new Promise((resolve) => rpc.listen(0, '127.0.0.1', resolve));
  const server = spawn(execPath, ['--import', './test/pinata-fixture.mjs', 'dist/main.js'], {
    env: { ...env, NODE_ENV: 'test', PINATA_GATEWAY_URL: 'https://records.invalid', PINATA_JWT: 'fixture', WEB_ORIGIN: origin, API_PORT: '33001',
      BASE_SEPOLIA_RPC_URL: 'http://127.0.0.1:' + rpc.address().port },
    stdio: 'ignore',
  });
  const db = new Pool({ connectionString: env.DATABASE_URL });
  const recordId = randomUUID();
  const doctorRecordId = randomUUID();
  const legacyHash = '0x' + createHash('sha256').update('legacy:' + recordId).digest('hex');
  const txHash = '0x' + createHash('sha256').update(recordId).digest('hex');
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
    assert.deepEqual(spec.paths['/appointments'].post.requestBody.content['application/json'].schema.required, ['txHash']);
    assert.deepEqual(spec.paths['/admin/appointments/disputes'].get.security, [{ ehr_session: [] }]);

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
    const ownerHeaders = { cookie: patientCookie, origin };
    const appointmentId = BigInt(txHash).toString();
    const slotStart = String(Math.floor(Date.now() / 1000) + 172800);
    const eventData = { id: appointmentId, doctor: wallet.address, patient: patient.address,
      slotId: txHash, slotStart, amountWei: '42' };
    async function escrowEvent(name, data, index, contract = deployment.ConsultationEscrow, hash = txHash) {
      await db.query(
        `INSERT INTO chain_events (chain_id, contract, block_number, block_hash, tx_hash, log_index, name, data)
         VALUES ($1, $2, 1, $3, $3, $4, $5, $6)`,
        [deployment.chainId, contract.toLowerCase(), hash, index, name, data],
      );
    }
    const verifyBooking = () => fetch(api + '/appointments', {
      method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ txHash }),
    });
    const slots = async () => {
      const response = await fetch(api + '/slots?doctor=' + wallet.address, { headers: ownerHeaders });
      assert.equal(response.status, 200);
      return response.json();
    };
    await escrowEvent('FeeSet', eventData, 2);
    await escrowEvent('SlotPublished', eventData, 3);
    assert.equal((await verifyBooking()).status, 409);
    assert.deepEqual(await slots(), [{ slotId: txHash, slotStart, amountWei: '42' }]);
    await escrowEvent('Booked', eventData, 4);
    const booking = await verifyBooking();
    assert.equal(booking.status, 201);
    assert.equal((await booking.json()).status, 'BOOKED');
    assert.deepEqual(await slots(), []);
    await escrowEvent('StatusChanged', { id: appointmentId, status: 3 }, 5);
    const legacy = deployment.legacyEscrows[0].address;
    await escrowEvent('SlotPublished', eventData, 3, legacy, legacyHash);
    await escrowEvent('Booked', eventData, 4, legacy, legacyHash);
    const historyResponse = await fetch(api + '/appointments', { headers: ownerHeaders });
    assert.equal(historyResponse.status, 200);
    const historyByContract = Object.fromEntries((await historyResponse.json()).map((entry) => [entry.escrow, entry.status]));
    assert.deepEqual(historyByContract, {
      [legacy.toLowerCase()]: 'BOOKED', [deployment.ConsultationEscrow.toLowerCase()]: 'CANCELLED',
    });
    assert.equal((await (await verifyBooking()).json()).status, 'CANCELLED');
    assert.deepEqual(await slots(), [{ slotId: txHash, slotStart, amountWei: '42' }]);
    const context = { patient: patient.address, recordId };
    const plaintext = new TextEncoder().encode('Synthetic clinical record');
    const { recordKey, record } = await encryptRecord(context, plaintext);
    const ownerKey = await deriveWalletKey(patient.address, await patient.signMessage({ message: walletKeyMessage(patient.address) }));
    const wrapped = await wrapRecordKey(context, recordKey, ownerKey.publicKey);
    const upload = new FormData();
    for (const [field, value] of Object.entries({
      id: recordId, category: 'synthetic', ciphertextHash: record.ciphertextHash, iv: record.iv,
      wrappedKey: wrapped.wrappedKey, keyIv: wrapped.iv, ephemeralPublicKey: wrapped.ephemeralPublicKey,
    })) upload.set(field, value);
    upload.set('file', new Blob([record.ciphertext]), 'record.bin');
    const uploaded = await fetch(api + '/records', { method: 'POST', headers: ownerHeaders, body: upload });
    assert.equal(uploaded.status, 201);
    const duplicate = await fetch(api + '/records', { method: 'POST', headers: ownerHeaders, body: upload });
    assert.equal(duplicate.status, 409);
    assert.equal((await fetch(api + '/access-history')).status, 401);
    const history = await fetch(api + '/access-history', { headers: ownerHeaders });
    assert.equal(history.status, 200);
    assert.deepEqual(await history.json(), { grants: [], views: [] });
    const list = await fetch(api + '/records', { headers: ownerHeaders });
    assert.equal(list.status, 200);
    assert.equal((await list.json())[0].confirmed, false);
    assert.equal((await fetch(api + '/records/' + recordId, { headers: ownerHeaders })).status, 404);
    await db.query('UPDATE users SET status = $1 WHERE wallet = $2', ['ACTIVE', wallet.address.toLowerCase()]);
    const directory = await fetch(api + '/doctors', { headers: ownerHeaders });
    assert.equal(directory.status, 200);
    assert.deepEqual((await directory.json()).find((entry) => entry.wallet === wallet.address.toLowerCase()),
      { wallet: wallet.address.toLowerCase(), name: 'Updated doctor' });
    const patients = await fetch(api + '/doctor/patients', { headers: { cookie: sessionCookie } });
    assert.equal(patients.status, 200);
    assert.deepEqual(await patients.json(), { patients: [], nextCursor: null });
    assert.equal((await fetch(api + '/doctor/patients', { headers: ownerHeaders })).status, 403);
    const doctorRead = () => fetch(api + '/records/' + recordId + '?patient=' + patient.address,
      { headers: { cookie: sessionCookie } });
    assert.equal((await doctorRead()).status, 403);
    assert.equal((await (await fetch(api + '/health')).json()).services.rpc, 'up');
    rpcAvailable = false;
    const unhealthy = await fetch(api + '/health');
    assert.equal(unhealthy.status, 503);
    assert.equal((await unhealthy.json()).services.rpc, 'down');
    assert.equal((await doctorRead()).status, 503);
    rpcAvailable = true;
    granted = true;
    const doctorKey = await deriveWalletKey(wallet.address, await wallet.signMessage({ message: walletKeyMessage(wallet.address) }));
    const shared = await wrapRecordKey(context, recordKey, doctorKey.publicKey);
    const share = await fetch(api + '/records/' + recordId + '/keys/' + wallet.address, {
      method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/json' },
      body: JSON.stringify(shared),
    });
    assert.equal(share.status, 201);
    assert.equal((await doctorRead()).status, 404);
    const event = { patient: patient.address, author: wallet.address, ciphertextHash: record.ciphertextHash };
    await db.query(
      `INSERT INTO chain_events (chain_id, contract, block_number, block_hash, tx_hash, log_index, name, data)
       VALUES ($1, $2, 1, $3, $3, 0, 'RecordAdded', $4)`,
      [deployment.chainId, deployment.EHRRegistry.toLowerCase(), txHash, event],
    );
    await db.query(
      `INSERT INTO chain_events (chain_id, contract, block_number, block_hash, tx_hash, log_index, name, data)
       VALUES ($1, $2, 1, $3, $3, 1, 'AccessGranted', $4)`,
      [deployment.chainId, deployment.EHRRegistry.toLowerCase(), txHash, { patient: patient.address, doctor: wallet.address }],
    );
    const listPatients = async (cookie) => {
      const response = await fetch(api + '/doctor/patients', { headers: { cookie } });
      assert.equal(response.status, 200);
      return (await response.json()).patients;
    };
    assert.deepEqual(await listPatients(sessionCookie), [patient.address.toLowerCase()]);
    const ownerRead = () => fetch(api + '/records/' + recordId, { headers: ownerHeaders });
    assert.equal((await ownerRead()).status, 404);
    await db.query('UPDATE chain_events SET data = $1 WHERE tx_hash = $2', [{ ...event, author: patient.address }, txHash]);
    const confirmed = await ownerRead();
    assert.equal(confirmed.status, 200);
    const downloaded = await confirmed.json();
    assert.equal(downloaded.transactionHash, txHash);
    const recovered = await unwrapRecordKey(context, downloaded.key, ownerKey.privateKey);
    assert.deepEqual(await decryptRecord(context, {
      ...downloaded, ciphertext: new Uint8Array(Buffer.from(downloaded.ciphertext, 'base64')),
    }, recovered), plaintext);
    const authorized = await doctorRead();
    assert.equal(authorized.status, 200);
    const doctorCopy = await authorized.json();
    assert.deepEqual(await unwrapRecordKey(context, doctorCopy.key, doctorKey.privateKey), recordKey);
    const otherNonce = await nonce(otherDoctor);
    const otherLogin = await verify(otherNonce.cookie, otherNonce.message, origin, otherDoctor);
    const otherCookie = otherLogin.headers.getSetCookie().find((header) => header.startsWith('ehr_session=')).split(';')[0];
    assert.equal((await profile({ role: 'DOCTOR', name: 'Other doctor', registrationNumber: 'REG-456' }, otherCookie)).status, 200);
    await db.query('UPDATE users SET status = $1 WHERE wallet = $2', ['ACTIVE', otherDoctor.address.toLowerCase()]);
    assert.deepEqual(await listPatients(otherCookie), []);
    const denied = await fetch(api + '/records/' + recordId + '?patient=' + patient.address, { headers: { cookie: otherCookie } });
    assert.equal(denied.status, 403);
    const audit = await (await fetch(api + '/access-history', { headers: ownerHeaders })).json();
    assert.deepEqual(audit.views.map(({ doctor, doctorName, recordId }) => [doctor, doctorName, recordId]),
      [[wallet.address.toLowerCase(), 'Updated doctor', recordId]]);
    const removeKeys = () => fetch(api + '/records/keys/' + wallet.address, { method: 'DELETE', headers: ownerHeaders });
    assert.equal((await removeKeys()).status, 409);
    granted = false;
    assert.deepEqual(await listPatients(sessionCookie), []);
    assert.equal((await doctorRead()).status, 403);
    assert.equal((await removeKeys()).status, 200);
    assert.equal((await db.query('SELECT 1 FROM record_keys WHERE record_id = $1', [recordId])).rowCount, 1);
    assert.equal((await fetch(api + '/records/' + recordId, { method: 'DELETE', headers: ownerHeaders })).status, 200);
    assert.equal((await db.query('SELECT 1 FROM record_keys WHERE record_id = $1', [recordId])).rowCount, 0);
    const doctorContext = { patient: patient.address, recordId: doctorRecordId };
    const doctorRecord = await encryptRecord(doctorContext, plaintext);
    const authorWrap = await wrapRecordKey(doctorContext, doctorRecord.recordKey, doctorKey.publicKey);
    const patientWrap = await wrapRecordKey(doctorContext, doctorRecord.recordKey, ownerKey.publicKey);
    const doctorUpload = new FormData();
    for (const [field, value] of Object.entries({
      id: doctorRecordId, patient: patient.address, category: 'synthetic', ciphertextHash: doctorRecord.record.ciphertextHash,
      iv: doctorRecord.record.iv, wrappedKey: authorWrap.wrappedKey, keyIv: authorWrap.iv, ephemeralPublicKey: authorWrap.ephemeralPublicKey,
      patientWrappedKey: patientWrap.wrappedKey, patientKeyIv: patientWrap.iv, patientEphemeralPublicKey: patientWrap.ephemeralPublicKey,
    })) doctorUpload.set(field, value);
    doctorUpload.set('file', new Blob([doctorRecord.record.ciphertext]), 'record.bin');
    const uploadAsDoctor = () => fetch(api + '/records', {
      method: 'POST', headers: { cookie: sessionCookie, origin }, body: doctorUpload,
    });
    assert.equal((await uploadAsDoctor()).status, 403);
    granted = true;
    assert.equal((await uploadAsDoctor()).status, 201);
    const authored = await fetch(api + '/records?patient=' + patient.address, { headers: { cookie: sessionCookie } });
    assert.equal(authored.status, 200);
    assert.deepEqual((await authored.json()).map(({ id, confirmed }) => [id, confirmed]), [[doctorRecordId, false]]);
    assert.equal((await db.query('SELECT 1 FROM record_keys WHERE record_id = $1', [doctorRecordId])).rowCount, 2);
    assert.equal((await fetch(api + '/records/' + doctorRecordId, { method: 'DELETE', headers: ownerHeaders })).status, 200);
    assert.equal((await fetch(api + '/admin/doctors', { headers: { cookie: sessionCookie } })).status, 403);
    await db.query("UPDATE users SET role = 'ADMIN' WHERE wallet = $1", [wallet.address.toLowerCase()]);
    assert.equal((await fetch(api + '/admin/doctors', { headers: { cookie: sessionCookie } })).status, 200);
    const disputes = await fetch(api + '/admin/appointments/disputes', { headers: { cookie: sessionCookie } });
    assert.equal(disputes.status, 200);
    assert.equal((await disputes.json()).some((item) => item.id === appointmentId), false);
    assert.equal((await fetch(api + '/records', { headers: { cookie: sessionCookie } })).status, 403);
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
    const wallets = [wallet, patient, otherDoctor].map((account) => account.address.toLowerCase());
    try {
      await db.query('DELETE FROM chain_events WHERE tx_hash = ANY($1::text[])', [[txHash, legacyHash]]);
      await db.query('DELETE FROM record_access_log WHERE record_id = $1', [recordId]);
      await db.query('DELETE FROM records WHERE id = ANY($1::uuid[])', [[recordId, doctorRecordId]]);
      await db.query('DELETE FROM "users" WHERE wallet = ANY($1::text[])', [wallets]);
      await db.query('DELETE FROM "auth_sessions" WHERE wallet = ANY($1::text[])', [wallets]);
      await db.query('DELETE FROM "auth_challenges" WHERE wallet = ANY($1::text[])', [wallets]);
    } finally {
      await db.end();
    }
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bytesToHex } from 'viem';
import {
  decryptRecord, deriveWalletKey, encryptRecord, maxPlaintextBytes,
  unwrapRecordKey, walletKeyMessage, wrapRecordKey,
} from '../lib/record-crypto.ts';

async function identity() {
  const wallet = privateKeyToAccount(generatePrivateKey());
  async function unlock() {
    const signature = await wallet.signMessage({ message: walletKeyMessage(wallet.address) });
    return deriveWalletKey(wallet.address, signature);
  }
  return { wallet, unlock, key: await unlock() };
}

test('patient reopens and shares the same ciphertext with a separate doctor', async () => {
  const patient = await identity();
  const doctor = await identity();
  const context = { patient: patient.wallet.address, recordId: crypto.randomUUID() };
  const plaintext = new TextEncoder().encode('Synthetic record: sample measurement 42.');
  const { record, recordKey } = await encryptRecord(context, plaintext);
  const wrapped = await wrapRecordKey(context, recordKey, patient.key.publicKey);
  const recovered = await patient.unlock();
  assert.equal(recovered.publicKey, patient.key.publicKey);
  const reopened = await unwrapRecordKey(context, wrapped, recovered.privateKey);
  assert.deepEqual(await decryptRecord(context, record, reopened), plaintext);
  const shared = await wrapRecordKey(context, reopened, doctor.key.publicKey);
  assert.notEqual(shared.ephemeralPublicKey, wrapped.ephemeralPublicKey);
  const doctorKey = await unwrapRecordKey(context, shared, doctor.key.privateKey);
  assert.deepEqual(await decryptRecord(context, record, doctorKey), plaintext);
  await assert.rejects(unwrapRecordKey(context, shared, patient.key.privateKey));
  const differentRecord = { ...context, recordId: crypto.randomUUID() };
  await assert.rejects(unwrapRecordKey(differentRecord, wrapped, recovered.privateKey));
  await assert.rejects(decryptRecord(differentRecord, record, reopened));
  await assert.rejects(decryptRecord({ ...context, patient: doctor.wallet.address }, record, reopened));

  const altered = record.ciphertext.slice();
  altered[0] ^= 1;
  await assert.rejects(decryptRecord(context, { ...record, ciphertext: altered }, reopened), /hash mismatch/);
  const forgedHash = bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', altered)));
  await assert.rejects(decryptRecord(context, { ...record, ciphertext: altered, ciphertextHash: forgedHash }, reopened));
});

test('accepts the size boundary and generates fresh keys and IVs', async () => {
  const { wallet } = await identity();
  const context = { patient: wallet.address, recordId: crypto.randomUUID() };
  const largest = new Uint8Array(maxPlaintextBytes);
  const { record } = await encryptRecord(context, largest);
  assert.equal(record.ciphertext.length, largest.length + 16);
  await assert.rejects(encryptRecord(context, new Uint8Array(maxPlaintextBytes + 1)), /exceeds/);
  const a = await encryptRecord(context, new Uint8Array());
  const b = await encryptRecord(context, new Uint8Array());
  assert.notDeepEqual(a.recordKey, b.recordKey);
  assert.notEqual(a.record.iv, b.record.iv);
});

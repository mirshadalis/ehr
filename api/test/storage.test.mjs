import assert from 'node:assert/strict';
import { test } from 'node:test';
import { env } from 'node:process';
import { PinataStorage } from '../dist/common/pinata.js';
import { encryptRecord, decryptRecord } from '../../web/lib/record-crypto.ts';

const context = { patient: '0x0000000000000000000000000000000000000001', recordId: 'storage-check' };
const sample = new TextEncoder().encode('Synthetic record for storage testing');
const cid = 'bafkreiaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const id = '12345678-1234-1234-1234-123456789abc';

test('Pinata transport sends ciphertext, checks downloads, and retries deletion', async () => {
  const { record, recordKey } = await encryptRecord(context, sample);
  let stored;
  const transport = async (url, options) => {
    switch (options.method) {
      case 'POST': {
        assert.equal(String(url), 'https://uploads.pinata.cloud/v3/files');
        const file = options.body.get('file');
        assert.equal(file.name, 'record.bin');
        stored = new Uint8Array(await file.arrayBuffer());
        assert.deepEqual(stored, record.ciphertext);
        assert.equal(options.body.get('network'), 'public');
        return Response.json({ data: { id, cid } });
      }
      case 'DELETE':
        assert.equal(String(url), 'https://api.pinata.cloud/v3/files/public/' + id);
        return new Response(null, { status: 404 });
      default:
        assert.equal(String(url), 'https://example.invalid/ipfs/' + cid);
        assert.equal(options.headers, undefined);
        return new Response(stored);
    }
  };
  const storage = new PinataStorage('synthetic-token', 'https://example.invalid', transport);
  const pin = await storage.upload(record.ciphertext, record.ciphertextHash);
  assert.deepEqual(pin, { id, cid });
  const ciphertext = await storage.download(pin.cid, record.ciphertextHash);
  assert.deepEqual(await decryptRecord(context, { ...record, ciphertext }, recordKey), sample);
  stored[0] ^= 1;
  await assert.rejects(storage.download(cid, record.ciphertextHash), /hash mismatch/);
  await storage.unpin(pin.id);
});

test('live synthetic Pinata round trip', { skip: env.EHR_LIVE_PINATA !== '1' }, async () => {
  const storage = new PinataStorage(env.PINATA_JWT, env.PINATA_GATEWAY_URL);
  const { record, recordKey } = await encryptRecord(context, sample);
  const pin = await storage.upload(record.ciphertext, record.ciphertextHash);
  try {
    const ciphertext = await storage.download(pin.cid, record.ciphertextHash);
    assert.deepEqual(await decryptRecord(context, { ...record, ciphertext }, recordKey), sample);
    const tampered = Uint8Array.from(ciphertext);
    tampered[0] ^= 1;
    await assert.rejects(decryptRecord(context, { ...record, ciphertext: tampered }, recordKey), /hash mismatch/);
  } finally {
    await storage.unpin(pin.id);
    recordKey.fill(0);
  }
});

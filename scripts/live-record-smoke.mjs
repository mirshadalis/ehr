import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { Pool } from 'pg';
import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  parseEventLogs,
} from 'viem';
import { baseSepolia } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import assert from 'node:assert/strict';
import deployment from '../contracts/abi/base-sepolia.json' with { type: 'json' };
import {
  decryptRecord,
  deriveWalletKey,
  encryptRecord,
  unwrapRecordKey,
  walletKeyMessage,
  wrapRecordKey,
} from '../web/lib/record-crypto.ts';

if (
  !process.env.DEPLOYER_PRIVATE_KEY ||
  !process.env.BASE_SEPOLIA_RPC_URL ||
  !process.env.DATABASE_URL ||
  !process.env.PINATA_JWT ||
  !process.env.PINATA_GATEWAY_URL
) {
  throw new Error(
    'Configure the testnet wallet, RPC, local database and Pinata before running this check',
  );
}

const api = 'http://127.0.0.1:33016';
const origin = 'http://127.0.0.1:3000';
const childEnv = {
  ...process.env,
  NODE_ENV: 'test',
  API_PORT: '33016',
  API_HOST: '127.0.0.1',
  WEB_ORIGIN: origin,
};
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const account = privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY);
const address = account.address.toLowerCase();
const cli = createPublicClient({
  chain: baseSepolia,
  transport: http(process.env.BASE_SEPOLIA_RPC_URL),
});
const signer = createWalletClient({
  account,
  chain: baseSepolia,
  transport: http(process.env.BASE_SEPOLIA_RPC_URL),
});
const registry = {
  address: deployment.EHRRegistry,
  abi: parseAbi([
    'function addRecord(address patient, bytes32 ciphertextHash)',
    'function encryptionKeys(address wallet) view returns (bytes32)',
    'event RecordAdded(address indexed patient,address indexed author,bytes32 ciphertextHash)',
  ]),
};
const context = { patient: account.address, recordId: randomUUID() };
const plaintext = new TextEncoder().encode(
  'Synthetic EHR verification ' + context.recordId,
);
let session, identity, generated, uploaded, createdProfile, indexed, hash;
let phase = 'startup';
const server = spawn(process.execPath, ['api/dist/main.js'], {
  env: childEnv,
  stdio: 'ignore',
});
function cookies(response, name) {
  return response.headers
    .getSetCookie()
    .find((s) => s.startsWith(name + '='))
    ?.split(';')[0];
}
async function request(
  path,
  { method = 'GET', body, cookie = session, form } = {},
) {
  return fetch(api + path, {
    method,
    headers: {
      origin,
      ...(cookie ? { cookie } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : form,
    signal: AbortSignal.timeout(90000),
  });
}
try {
  await db.query('select 1');
  for (let i = 0; i < 50; i++) {
    try {
      if ((await request('/')).ok) break;
    } catch { /* The API may still be starting. */ }
    if (i === 49) throw Error('API startup timeout');
    await setTimeout(150);
  }
  phase = 'session';
  const nr = await request('/auth/nonce?wallet=' + account.address);
  assert.equal(nr.status, 200);
  const { message } = await nr.json();
  const login = await request('/auth/verify', {
    method: 'POST',
    cookie: nr.headers.getSetCookie()[0].split(';')[0],
    body: { message, signature: await account.signMessage({ message }) },
  });
  assert.equal(login.status, 201);
  session = cookies(login, 'ehr_session');
  assert.ok(session);
  const profile = (await (await request('/me')).json()).profile;
  if (!profile) {
    assert.equal(
      (
        await request('/me', {
          method: 'PATCH',
          body: { role: 'PATIENT', name: 'Synthetic test patient' },
        })
      ).status,
      200,
    );
    createdProfile = true;
  } else {
    assert.equal(profile.role, 'PATIENT');
    assert.equal(profile.status, 'ACTIVE');
  }
  phase = 'encrypt and upload';
  identity = await deriveWalletKey(
    account.address,
    await account.signMessage({ message: walletKeyMessage(account.address) }),
  );
  assert.equal(await cli.getChainId(), baseSepolia.id);
  assert.equal(
    await cli.readContract({
      ...registry,
      functionName: 'encryptionKeys',
      args: [account.address],
    }),
    identity.publicKey,
  );
  generated = await encryptRecord(context, plaintext);
  const { record, recordKey } = generated;
  const wrapped = await wrapRecordKey(context, recordKey, identity.publicKey);
  const form = new FormData();
  form.set('file', new Blob([record.ciphertext]), 'synthetic.bin');
  for (const [key, value] of Object.entries({
    id: context.recordId,
    category: 'synthetic-live',
    ciphertextHash: record.ciphertextHash,
    iv: record.iv,
    wrappedKey: wrapped.wrappedKey,
    keyIv: wrapped.iv,
    ephemeralPublicKey: wrapped.ephemeralPublicKey,
  }))
    form.set(key, value);
  assert.equal(
    (await request('/records', { method: 'POST', form })).status,
    201,
  );
  uploaded = true;
  assert.equal((await request('/records/' + context.recordId)).status, 404);
  phase = 'anchor';
  hash = await signer.writeContract({
    ...registry,
    functionName: 'addRecord',
    args: [account.address, record.ciphertextHash],
  });
  const receipt = await cli.waitForTransactionReceipt({
    hash,
    timeout: 120000,
  });
  assert.equal(receipt.status, 'success');
  console.log(
    'Synthetic record anchored:',
    hash,
    'at block',
    receipt.blockNumber.toString(),
  );
  phase = 'finality and indexing';
  const deadline = Date.now() + 45 * 60 * 1000;
  while (Date.now() < deadline) {
    const block = await cli
      .getBlock({ blockTag: 'finalized' })
      .catch(() => null);
    if (block && block.number >= receipt.blockNumber) {
      const indexer = spawn(
        process.execPath,
        ['api/dist/indexer-runner.js', '--once'],
        { env: childEnv, stdio: 'ignore' },
      );
      const code = await new Promise((resolve) => {
        indexer.once('exit', resolve);
        indexer.once('error', () => resolve(1));
      });
      if (code === 0) {
        const { rowCount } = await db.query(
          "SELECT 1 FROM chain_events WHERE tx_hash=$1 AND name='RecordAdded'",
          [hash],
        );
        if (rowCount === 1) {
          indexed = true;
          break;
        }
      }
    }
    await setTimeout(30000);
  }
  assert.ok(indexed, 'Finalized anchor was not indexed within 45 minutes');
  phase = 'download and decrypt';
  const response = await request('/records/' + context.recordId);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.transactionHash, hash);
  assert.equal(result.ciphertextHash, record.ciphertextHash);
  const logs = parseEventLogs({
    abi: registry.abi,
    eventName: 'RecordAdded',
    logs: receipt.logs,
  });
  assert.ok(
    logs.some(
      (event) =>
        event.address.toLowerCase() === registry.address.toLowerCase() &&
        event.args.ciphertextHash === result.ciphertextHash &&
        event.args.patient.toLowerCase() === address &&
        event.args.author.toLowerCase() === address,
    ),
  );
  const recovered = await unwrapRecordKey(
    context,
    result.key,
    identity.privateKey,
  );
  try {
    assert.deepEqual(
      await decryptRecord(
        context,
        {
          ...result,
          ciphertext: new Uint8Array(Buffer.from(result.ciphertext, 'base64')),
        },
        recovered,
      ),
      plaintext,
    );
  } finally {
    recovered.fill(0);
  }
  console.log(
    'Finalized API download decrypted byte for byte through the live Pinata gateway.',
  );
} catch (error) {
  console.error(
    'Live verification failed during ' +
      phase +
      (error.code === 'ERR_ASSERTION'
        ? ': ' + error.message.split('\n')[0]
        : '.'),
  );
  process.exitCode = 1;
} finally {
  try {
    if (
      uploaded &&
      (await request('/records/' + context.recordId, { method: 'DELETE' }).then(
        (r) => r.ok,
      ))
    ) {
      await db.query('DELETE FROM records WHERE id=$1', [context.recordId]);
      console.log('Synthetic upload unpinned and fixture removed.');
    } else if (uploaded) {
      console.error('Cleanup needs retry for record ' + context.recordId);
      process.exitCode = 1;
    }
    if (session) await request('/auth/logout', { method: 'POST' });
    if (createdProfile)
      await db.query('DELETE FROM users WHERE wallet=$1', [address]);
  } catch {
    console.error('Live verification cleanup failed.');
    process.exitCode = 1;
  }
  identity?.privateKey.fill(0);
  generated?.recordKey.fill(0);
  await db.end();
  server.kill();
}

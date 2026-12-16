import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { env } from 'node:process';
import { test } from 'node:test';
import { Pool } from 'pg';
import { encodeAbiParameters, encodeEventTopics, parseAbi } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { reconcileDoctorStatuses } from '../dist/indexer/doctor-status.js';
import { indexBatch } from '../dist/indexer/indexer.js';
import { cleanExpiredRecords } from '../dist/indexer/record-cleanup.js';

test('finalized event ingestion resumes from PostgreSQL and deduplicates competing workers', async () => {
  const db = new Pool({ connectionString: env.DATABASE_URL });
  const restarted = new Pool({ connectionString: env.DATABASE_URL });
  const address = privateKeyToAccount(generatePrivateKey()).address;
  const chainId = 31337;
  const abi = parseAbi(['event FeeSet(address indexed doctor, uint256 amountWei)']);
  const contract = { address, abi, startBlock: 10n };
  const hash = (block) => '0x' + block.toString(16).padStart(64, '0');
  const makeLog = (block) => ({
    address, blockNumber: block, blockHash: hash(block), transactionHash: address + hash(block).slice(-24),
    logIndex: 0, removed: false, topics: encodeEventTopics({ abi, eventName: 'FeeSet', args: { doctor: address } }),
    data: encodeAbiParameters([{ type: 'uint256' }], [1000n + block]),
  });
  const logs = [makeLog(10n), makeLog(12n)];
  const rpc = {
    getBlock: async ({ blockNumber }) => ({ hash: hash(blockNumber) }),
    getLogs: async ({ fromBlock, toBlock }) => logs.filter((log) => log.blockNumber >= fromBlock && log.blockNumber <= toBlock),
  };
  const read = () => restarted.query(
    'SELECT block_number, data FROM chain_events WHERE chain_id = $1 AND contract = $2 ORDER BY block_number',
    [chainId, address.toLowerCase()],
  );
  try {
    assert.equal(await indexBatch(db, rpc, chainId, contract, 9n), false);
    assert.equal(await indexBatch(db, rpc, chainId, contract, 10n), true);
    await db.end();
    assert.deepEqual((await read()).rows.map((row) => row.block_number), ['10']);

    await assert.rejects(indexBatch(restarted, { ...rpc, getLogs: async () => { throw new Error('RPC unavailable'); } },
      chainId, contract, 12n), /RPC unavailable/);
    await assert.rejects(indexBatch(restarted, { ...rpc, getBlock: async () => ({ hash: hash(999n) }) },
      chainId, contract, 12n), /checkpoint no longer matches/);

    const results = await Promise.all([
      indexBatch(restarted, rpc, chainId, contract, 12n),
      indexBatch(restarted, rpc, chainId, contract, 12n),
    ]);
    assert.deepEqual(results.sort(), [false, true]);
    const rows = (await read()).rows;
    assert.deepEqual(rows.map((row) => row.block_number), ['10', '12']);
    assert.deepEqual(rows.map((row) => row.data.amountWei), ['1010', '1012']);
    assert.equal(await indexBatch(restarted, rpc, chainId, contract, 12n), false);
  } finally {
    if (!db.ending) await db.end();
    try {
      await restarted.query('DELETE FROM chain_events WHERE chain_id = $1 AND contract = $2', [chainId, address.toLowerCase()]);
      await restarted.query('DELETE FROM indexer_state WHERE chain_id = $1 AND contract = $2', [chainId, address.toLowerCase()]);
    } finally {
      await restarted.end();
    }
  }
});

test('expiry waits for indexing and preserves anchored records', async () => {
  const db = new Pool({ connectionString: env.DATABASE_URL });
  const client = await db.connect();
  const chainId = 31338;
  const wallet = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
  const registry = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
  const expired = randomUUID();
  const anchored = randomUUID();
  const pin = randomUUID();
  const pendingHash = '0x' + '3'.repeat(64);
  const confirmedHash = '0x' + '4'.repeat(64);
  const iv = '0x' + '5'.repeat(24);
  const read = async (id) => (await client.query('SELECT deleted_at, pin_id FROM records WHERE id = $1', [id])).rows[0];
  const indexedAt = new Date();
  const clean = (storage) => cleanExpiredRecords(client, storage, chainId, registry, 12n, indexedAt);
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO records(id,owner_wallet,author_wallet,category,ciphertext_hash,iv,pin_id,created_at)
       VALUES ($1,$2,$2,'test',$3,$4,$5,now()-interval '25 hours'),
              ($6,$2,$2,'test',$7,$4,NULL,now()-interval '25 hours')`,
      [expired, wallet, pendingHash, iv, pin, anchored, confirmedHash],
    );
    await client.query(
      'INSERT INTO record_keys VALUES ($1,$2,$3,$4,$5)',
      [expired, wallet, '0x' + '6'.repeat(96), '0x' + '7'.repeat(64), iv],
    );
    await clean({ unpin: async () => undefined });
    assert.equal((await read(expired)).deleted_at, null);
    await client.query('INSERT INTO indexer_state(chain_id,contract,last_block) VALUES ($1,$2,12)', [chainId, registry]);
    await client.query(
      `INSERT INTO chain_events VALUES ($1,$2,11,$3,$4,0,'RecordAdded',$5)`,
      [chainId, registry, pendingHash, confirmedHash, { patient: wallet, author: wallet, ciphertextHash: confirmedHash }],
    );
    await clean({ unpin: async (id) => { if (id === pin) throw Error('Temporary failure'); } });
    assert.ok((await read(expired)).deleted_at);
    assert.equal((await read(expired)).pin_id, pin);
    assert.equal((await read(anchored)).deleted_at, null);
    assert.equal((await client.query('SELECT 1 FROM record_keys WHERE record_id = $1', [expired])).rowCount, 0);
    await clean({ unpin: async () => undefined });
    assert.equal((await read(expired)).pin_id, null);
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await db.end();
  }
});

test('doctor profiles follow the latest finalized registry status', async () => {
  const db = new Pool({ connectionString: env.DATABASE_URL });
  const wallet = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
  const registry = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
  const chainId = 31339;
  async function apply(name, index) {
    const hash = '0x' + index.toString(16).padStart(64, '0');
    await db.query(
      `INSERT INTO chain_events VALUES ($1,$2,1,$3,$3,$4,$5,$6)`,
      [chainId, registry, hash, index, name, { doctor: wallet }],
    );
    await reconcileDoctorStatuses(db, chainId, registry);
    return (await db.query('SELECT status FROM users WHERE wallet = $1', [wallet])).rows[0].status;
  }
  try {
    await db.query("INSERT INTO users (id, wallet, role, status, updated_at) VALUES ($1, $2, 'DOCTOR', 'PENDING', now())",
      [randomUUID(), wallet]);
    assert.equal(await apply('DoctorApplied', 0), 'PENDING');
    assert.equal(await apply('DoctorVerified', 1), 'ACTIVE');
    assert.equal(await apply('DoctorSuspended', 2), 'SUSPENDED');
    assert.equal(await apply('DoctorVerified', 3), 'ACTIVE');
  } finally {
    try {
      await db.query('DELETE FROM chain_events WHERE chain_id = $1 AND contract = $2', [chainId, registry]);
      await db.query('DELETE FROM users WHERE wallet = $1', [wallet]);
    } finally {
      await db.end();
    }
  }
});

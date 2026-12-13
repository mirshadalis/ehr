import assert from 'node:assert/strict';
import { env } from 'node:process';
import { test } from 'node:test';
import { Pool } from 'pg';
import { encodeAbiParameters, encodeEventTopics, parseAbi } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { indexBatch } from '../dist/indexer.js';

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

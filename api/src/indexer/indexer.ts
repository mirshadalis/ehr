import type { Pool } from 'pg';
import { decodeEventLog } from 'viem';
import type { Abi, Address, Hash, Log } from 'viem';

export type IndexerContract = { address: Address; startBlock: bigint; abi: Abi };
type ChainReader = {
  getBlock(input: { blockNumber: bigint }): Promise<{ hash: Hash | null }>;
  getLogs(input: { address: Address; fromBlock: bigint; toBlock: bigint }): Promise<Log[]>;
};
type Checkpoint = { last_block: string; last_block_hash: string | null };
// The public Base Sepolia RPC caps eth_getLogs queries at 200 blocks.
const batchSize = 200n;

export async function indexBatch(
  db: Pool, rpc: ChainReader, chainId: number, contract: IndexerContract, finalizedBlock: bigint,
  blocksPerBatch = batchSize,
) {
  const address = contract.address.toLowerCase();
  await db.query(
    `INSERT INTO indexer_state (chain_id, contract, last_block)
     VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
    [chainId, address, (contract.startBlock - 1n).toString()],
  );
  const { rows: [checkpoint] } = await db.query<Checkpoint>(
    'SELECT last_block, last_block_hash FROM indexer_state WHERE chain_id = $1 AND contract = $2',
    [chainId, address],
  );
  const lastBlock = BigInt(checkpoint.last_block);
  if (finalizedBlock < lastBlock) return false;
  if (checkpoint.last_block_hash) {
    const block = await rpc.getBlock({ blockNumber: lastBlock });
    if (block.hash !== checkpoint.last_block_hash) throw new Error('Finalized checkpoint no longer matches the chain');
  }
  if (finalizedBlock === lastBlock) return false;

  const fromBlock = lastBlock + 1n;
  const toBlock = finalizedBlock - lastBlock > blocksPerBatch ? lastBlock + blocksPerBatch : finalizedBlock;
  const [logs, endBlock] = await Promise.all([
    rpc.getLogs({ address: contract.address, fromBlock, toBlock }),
    rpc.getBlock({ blockNumber: toBlock }),
  ]);
  if (!endBlock.hash) throw new Error('Missing finalized block hash');
  const events = logs.map((log) => {
    if (log.removed || !log.blockHash || !log.transactionHash || log.blockNumber === null ||
        log.logIndex === null || log.blockNumber < fromBlock || log.blockNumber > toBlock ||
        log.address.toLowerCase() !== address) {
      throw new Error('Unexpected log in finalized batch');
    }
    const { eventName, args } = decodeEventLog({ abi: contract.abi, data: log.data, topics: log.topics });
    return [
      chainId, address, log.blockNumber.toString(), log.blockHash, log.transactionHash, log.logIndex, eventName,
      JSON.stringify(args ?? {}, (_key, value: unknown) => typeof value === 'bigint' ? value.toString() : value),
    ];
  });

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // The guarded update serializes competing workers. Its checkpoint is visible only after the inserts commit.
    const claim = await client.query(
      `UPDATE indexer_state SET last_block = $3, last_block_hash = $4
       WHERE chain_id = $1 AND contract = $2 AND last_block = $5`,
      [chainId, address, toBlock.toString(), endBlock.hash, checkpoint.last_block],
    );
    if (!claim.rowCount) {
      await client.query('ROLLBACK');
      return false;
    }
    for (const event of events) {
      await client.query(
        `INSERT INTO chain_events (chain_id, contract, block_number, block_hash, tx_hash, log_index, name, data)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING`,
        event,
      );
    }
    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

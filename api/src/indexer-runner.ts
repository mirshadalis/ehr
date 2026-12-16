import { readFileSync } from 'node:fs';
import process from 'node:process';
import { setTimeout } from 'node:timers/promises';
import { Pool } from 'pg';
import { createPublicClient, getAddress, http } from 'viem';
import type { Abi } from 'viem';
import { baseSepolia } from 'viem/chains';
import { reconcileDoctorStatuses } from './indexer/doctor-status.js';
import { indexBatch } from './indexer/indexer.js';
import type { IndexerContract } from './indexer/indexer.js';
import { PinataStorage } from './common/pinata.js';
import { cleanExpiredRecords } from './indexer/record-cleanup.js';

const { env, argv } = process;
const abiDirectory = new URL('../../contracts/abi/', import.meta.url);
function readJson(name: string): unknown {
  return JSON.parse(readFileSync(new URL(name + '.json', abiDirectory), 'utf8'));
}

async function run() {
  if (!env.BASE_SEPOLIA_RPC_URL || !env.DATABASE_URL) throw new Error('Indexer environment is incomplete');
  const deployments = readJson('base-sepolia') as {
    chainId: number; EHRRegistry: string; ConsultationEscrow: string;
    legacyEscrows: { address: string; startBlock: number }[];
    deploymentBlocks: Record<'EHRRegistry' | 'ConsultationEscrow', number>;
  };
  const contracts: IndexerContract[] = (['EHRRegistry', 'ConsultationEscrow'] as const).map((name) => ({
    address: getAddress(deployments[name]),
    startBlock: BigInt(deployments.deploymentBlocks[name]),
    abi: readJson(name) as Abi,
  }));
  for (const legacy of deployments.legacyEscrows) {
    contracts.push({ address: getAddress(legacy.address), startBlock: BigInt(legacy.startBlock), abi: contracts[1].abi });
  }
  const rpc = createPublicClient({ chain: baseSepolia, transport: http(env.BASE_SEPOLIA_RPC_URL) });
  if (deployments.chainId !== baseSepolia.id || await rpc.getChainId() !== baseSepolia.id) {
    throw new Error('Indexer RPC must use Base Sepolia');
  }

  const db = new Pool({ connectionString: env.DATABASE_URL });
  const storage = env.PINATA_JWT && env.PINATA_GATEWAY_URL
    ? new PinataStorage(env.PINATA_JWT, env.PINATA_GATEWAY_URL)
    : undefined;
  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());
  process.once('SIGTERM', () => stop.abort());
  const singleRun = argv.includes('--once');
  const batchSize = env.INDEXER_BLOCKS_PER_BATCH === undefined ? undefined : BigInt(env.INDEXER_BLOCKS_PER_BATCH);
  if (batchSize !== undefined && (batchSize < 1n || batchSize > 10_000n)) {
    throw new Error('INDEXER_BLOCKS_PER_BATCH must be between 1 and 10000');
  }
  try {
    do {
      try {
        const finalized = await rpc.getBlock({ blockTag: 'finalized' });
        let moved: boolean;
        do {
          moved = false;
          for (const contract of contracts) {
            if (stop.signal.aborted) break;
            if (await indexBatch(db, rpc, baseSepolia.id, contract, finalized.number, batchSize)) moved = true;
          }
        } while (moved && !stop.signal.aborted);
        if (!stop.signal.aborted) await reconcileDoctorStatuses(db, baseSepolia.id, contracts[0].address);
        if (storage && !stop.signal.aborted) {
          const failures = await cleanExpiredRecords(
            db, storage, baseSepolia.id, contracts[0].address.toLowerCase(), finalized.number,
            new Date(Number(finalized.timestamp) * 1000),
          );
          if (failures) console.error('Record cleanup will retry ' + failures + ' failed unpin operations.');
        }
      } catch {
        if (singleRun) throw new Error('Indexer pass failed. Check chain access, migrations and checkpoint consistency.');
        console.error('Indexer pass failed. Retrying from the last committed checkpoint.');
      }
      if (singleRun || stop.signal.aborted) break;
      await setTimeout(12_000, undefined, { signal: stop.signal }).catch(() => undefined);
    } while (!stop.signal.aborted);
  } finally {
    await db.end();
  }
}

run().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});

import { readFileSync } from 'node:fs';
import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { createPublicClient, http, parseAbi } from 'viem';
import type { Address } from 'viem';
import { baseSepolia } from 'viem/chains';

export type BaseSepoliaDeployment = {
  chainId: number;
  EHRRegistry: string;
  ConsultationEscrow: string;
  legacyEscrows: { address: string; startBlock: number }[];
  deploymentBlocks: Record<'EHRRegistry' | 'ConsultationEscrow', number>;
};

export const deployment: BaseSepoliaDeployment = JSON.parse(
  readFileSync(new URL('../../../contracts/abi/base-sepolia.json', import.meta.url), 'utf8'),
);

export const chainId = deployment.chainId;
export const registryAddress = deployment.EHRRegistry.toLowerCase();
export const activeEscrow = deployment.ConsultationEscrow.toLowerCase();
export const escrowAddresses = [
  activeEscrow,
  ...deployment.legacyEscrows.map(({ address }) => address.toLowerCase()),
];
export const escrow = [chainId, escrowAddresses] as const;

export type TrackedContract = {
  name: string;
  role: 'Active' | 'Active Escrow' | 'Historical Settlement Only';
  address: string;
  startBlock: number;
};

export const trackedContracts: TrackedContract[] = [
  {
    name: 'EHRRegistry',
    role: 'Active',
    address: registryAddress,
    startBlock: Number(deployment.deploymentBlocks.EHRRegistry),
  },
  {
    name: 'ConsultationEscrow',
    role: 'Active Escrow',
    address: activeEscrow,
    startBlock: Number(deployment.deploymentBlocks.ConsultationEscrow),
  },
  ...deployment.legacyEscrows.map((legacy) => ({
    name: 'ConsultationEscrow (Legacy)',
    role: 'Historical Settlement Only' as const,
    address: legacy.address.toLowerCase(),
    startBlock: Number(legacy.startBlock),
  })),
];

export const trackedContractAddresses = trackedContracts.map((entry) => entry.address);

export const anchorSql = `
  SELECT e.tx_hash FROM chain_events e
  WHERE e.chain_id = $2 AND e.contract = $3 AND e.name = 'RecordAdded'
    AND lower(e.data->>'patient') = r.owner_wallet AND lower(e.data->>'author') = r.author_wallet
    AND e.data->>'ciphertextHash' = r.ciphertext_hash
  ORDER BY e.block_number, e.log_index LIMIT 1`;

// Events, including cancellations and rebookings, are ordered by their canonical log position.
export const bookedSql = `
  SELECT b.contract AS escrow, b.data->>'id' AS id, lower(b.data->>'patient') AS patient, lower(b.data->>'doctor') AS doctor,
         b.data->>'slotId' AS "slotId", b.data->>'slotStart' AS "slotStart",
         b.data->>'amountWei' AS "amountWei", b.tx_hash AS "transactionHash",
         CASE COALESCE(status.data->>'status', '1')
           WHEN '1' THEN 'BOOKED' WHEN '2' THEN 'COMPLETED' WHEN '3' THEN 'CANCELLED'
           WHEN '4' THEN 'CLAIMED' WHEN '5' THEN 'DISPUTED'
         END AS status
  FROM chain_events b
  LEFT JOIN LATERAL (
    SELECT data FROM chain_events s WHERE s.chain_id = b.chain_id AND s.contract = b.contract
      AND s.name = 'StatusChanged' AND s.data->>'id' = b.data->>'id'
      AND (s.block_number, s.log_index) > (b.block_number, b.log_index)
    ORDER BY s.block_number DESC, s.log_index DESC LIMIT 1
  ) status ON true
  WHERE b.chain_id = $1 AND b.contract = ANY($2::text[]) AND b.name = 'Booked'`;

const accessAbi = parseAbi(['function hasAccess(address patient, address doctor) view returns (bool)']);

export function hex(value: unknown, length: number) {
  if (typeof value !== 'string' || value.length !== length * 2 + 2 || !/^0x[0-9a-f]+$/i.test(value)) {
    throw new BadRequestException('Invalid encrypted record metadata');
  }
  return value.toLowerCase();
}

export async function hasLiveGrant(owner: string, doctor: string) {
  const url = process.env.BASE_SEPOLIA_RPC_URL;
  if (!url) throw new ServiceUnavailableException('Record authorization is unavailable');
  const client = createPublicClient({ chain: baseSepolia, transport: http(url, { timeout: 5000, retryCount: 0 }) });
  let allowed: boolean;
  try {
    if ((await client.getChainId()) !== baseSepolia.id) throw new Error('Unexpected chain');
    allowed = await client.readContract({
      address: deployment.EHRRegistry as Address,
      abi: accessAbi,
      functionName: 'hasAccess',
      args: [owner as Address, doctor as Address],
      blockTag: 'latest',
    });
  } catch {
    throw new ServiceUnavailableException('Record authorization is unavailable');
  }
  return allowed;
}

export async function requireLiveGrant(owner: string, doctor: string) {
  if (!(await hasLiveGrant(owner, doctor))) throw new ForbiddenException('No active record grant');
}

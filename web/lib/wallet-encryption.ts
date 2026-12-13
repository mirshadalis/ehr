import { createPublicClient, createWalletClient, custom, getAddress, parseAbi, verifyMessage, zeroHash } from 'viem';
import type { Address, EIP1193Provider } from 'viem';
import { baseSepolia } from 'viem/chains';
import deployments from '../../contracts/abi/base-sepolia.json';
import { deriveWalletKey, walletKeyMessage } from './record-crypto';

export const registry = {
  address: getAddress(deployments.EHRRegistry),
  abi: parseAbi([
    'function encryptionKeys(address wallet) view returns (bytes32)',
    'function setEncryptionKey(bytes32 publicKey)',
    'function registeredPatient(address wallet) view returns (bool)',
    'function registerPatient()',
    'function doctorStatus(address doctor) view returns (uint8)',
    'function applyDoctor()',
    'function verifyDoctor(address doctor)',
    'function suspendDoctor(address doctor)',
    'function addRecord(address patient, bytes32 ciphertextHash)',
    'function grantAccess(address doctor, uint64 expiresAt)',
    'function revokeAccess(address doctor)',
    'event RecordAdded(address indexed patient, address indexed author, bytes32 ciphertextHash)',
  ]),
};

export function chainClient(provider: EIP1193Provider) {
  return createPublicClient({ chain: baseSepolia, transport: custom(provider) });
}

export async function readRecipientKey(provider: EIP1193Provider, wallet: Address) {
  const client = chainClient(provider);
  if (await client.getChainId() !== baseSepolia.id) throw new Error('Select Base Sepolia');
  const key = await client.readContract({ ...registry, functionName: 'encryptionKeys', args: [wallet] });
  if (key === zeroHash) throw new Error('Recipient has no published encryption key');
  return key;
}

export async function unlockWalletKey(provider: EIP1193Provider, account: Address) {
  const client = chainClient(provider);
  if (await client.getChainId() !== baseSepolia.id) throw new Error('Select Base Sepolia');
  const wallet = createWalletClient({ account, chain: baseSepolia, transport: custom(provider) });
  const message = walletKeyMessage(account);
  const signature = await wallet.signMessage({ message });
  if (!await verifyMessage({ address: account, message, signature })) throw new Error('Wallet signature mismatch');
  const key = await deriveWalletKey(account, signature);
  try {
    const published = await client.readContract({ ...registry, functionName: 'encryptionKeys', args: [account] });
    if (published === zeroHash) {
      const hash = await wallet.writeContract({ ...registry, functionName: 'setEncryptionKey', args: [key.publicKey] });
      if ((await client.waitForTransactionReceipt({ hash })).status !== 'success') throw new Error('Key publication failed');
    } else if (published !== key.publicKey) {
      throw new Error('Wallet signature does not reproduce the published encryption key');
    }
    return key;
  } catch (error) {
    key.privateKey.fill(0);
    throw error;
  }
}

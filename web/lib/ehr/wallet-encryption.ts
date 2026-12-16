import {
  createPublicClient,
  createWalletClient,
  custom,
  getAddress,
  parseAbi,
  verifyMessage,
  zeroHash,
} from "viem";
import type { Address, EIP1193Provider, Hex } from "viem";
import { baseSepolia } from "viem/chains";
import deployments from "../../../contracts/abi/base-sepolia.json";
import { deriveWalletKey, walletKeyMessage } from "./record-crypto";

export const BASE_SEPOLIA_CHAIN_ID = baseSepolia.id;
export const BASE_SEPOLIA_EXPLORER = "https://sepolia.basescan.org";

export function explorerTxUrl(hash: string): string {
  return `${BASE_SEPOLIA_EXPLORER}/tx/${encodeURIComponent(hash)}`;
}

export function explorerAddressUrl(address: string): string {
  return `${BASE_SEPOLIA_EXPLORER}/address/${encodeURIComponent(address)}`;
}

export function shortAddress(address: string, chars = 4): string {
  if (!address || address.length < chars * 2 + 4) return address;
  return `${address.slice(0, chars + 2)}…${address.slice(-chars)}`;
}

export const contractDeployments = deployments;

export const registry = {
  address: getAddress(deployments.EHRRegistry),
  abi: parseAbi([
    "function encryptionKeys(address wallet) view returns (bytes32)",
    "function setEncryptionKey(bytes32 publicKey)",
    "function registeredPatient(address wallet) view returns (bool)",
    "function registerPatient()",
    "function doctorStatus(address doctor) view returns (uint8)",
    "function hasAccess(address patient, address doctor) view returns (bool)",
    "function applyDoctor()",
    "function verifyDoctor(address doctor)",
    "function suspendDoctor(address doctor)",
    "function addRecord(address patient, bytes32 ciphertextHash)",
    "function grantAccess(address doctor, uint64 expiresAt)",
    "function revokeAccess(address doctor)",
    "event RecordAdded(address indexed patient, address indexed author, bytes32 ciphertextHash)",
  ]),
};

export function chainClient(provider: EIP1193Provider) {
  return createPublicClient({ chain: baseSepolia, transport: custom(provider) });
}

export async function readEncryptionKey(
  provider: EIP1193Provider,
  wallet: Address,
): Promise<Hex | null> {
  const client = chainClient(provider);
  if ((await client.getChainId()) !== baseSepolia.id) {
    throw new Error("Select Base Sepolia");
  }
  const key = await client.readContract({
    ...registry,
    functionName: "encryptionKeys",
    args: [wallet],
  });
  return key === zeroHash ? null : key;
}

export async function readRecipientKey(provider: EIP1193Provider, wallet: Address) {
  const key = await readEncryptionKey(provider, wallet);
  if (!key) throw new Error("Recipient has no published encryption key");
  return key;
}

export async function readDoctorStatus(
  provider: EIP1193Provider,
  doctor: Address,
): Promise<0 | 1 | 2 | 3> {
  const client = chainClient(provider);
  if ((await client.getChainId()) !== baseSepolia.id) {
    throw new Error("Select Base Sepolia");
  }
  const raw = await client.readContract({
    ...registry,
    functionName: "doctorStatus",
    args: [doctor],
  });
  return Number(raw) as 0 | 1 | 2 | 3;
}

export async function readHasAccess(
  provider: EIP1193Provider,
  patient: Address,
  doctor: Address,
): Promise<boolean> {
  const client = chainClient(provider);
  if ((await client.getChainId()) !== baseSepolia.id) {
    throw new Error("Select Base Sepolia");
  }
  return client.readContract({
    ...registry,
    functionName: "hasAccess",
    args: [patient, doctor],
  });
}

export async function unlockWalletKey(provider: EIP1193Provider, account: Address) {
  const client = chainClient(provider);
  if ((await client.getChainId()) !== baseSepolia.id) {
    throw new Error("Select Base Sepolia");
  }
  const wallet = createWalletClient({ account, chain: baseSepolia, transport: custom(provider) });
  const message = walletKeyMessage(account);
  const signature = await wallet.signMessage({ message });
  if (!(await verifyMessage({ address: account, message, signature }))) {
    throw new Error("Wallet signature mismatch");
  }
  const key = await deriveWalletKey(account, signature);
  try {
    const published = await client.readContract({
      ...registry,
      functionName: "encryptionKeys",
      args: [account],
    });
    if (published === zeroHash) {
      const hash = await wallet.writeContract({
        ...registry,
        functionName: "setEncryptionKey",
        args: [key.publicKey],
      });
      if ((await client.waitForTransactionReceipt({ hash })).status !== "success") {
        throw new Error("Key publication failed");
      }
    } else if (published !== key.publicKey) {
      throw new Error("Wallet signature does not reproduce the published encryption key");
    }
    return key;
  } catch (error) {
    key.privateKey.fill(0);
    throw error;
  }
}

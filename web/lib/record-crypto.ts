import { x25519 } from '@noble/curves/ed25519.js';
import { bytesToHex, getAddress, hexToBytes } from 'viem';
import type { Address, Hex } from 'viem';

const encoder = new TextEncoder();
const namespace = 'Blockchain EHR | Base Sepolia | encryption v1';
export const maxPlaintextBytes = 10 * 1024 * 1024;
export const recommendedStagingBytes = 1024 * 1024; // 1 MiB recommended for hosted staging (Vercel 4.5 MB limit)
export type RecordContext = { patient: Address; recordId: string };
export type WrappedKey = { ephemeralPublicKey: Hex; iv: Hex; wrappedKey: Hex };
export type EncryptedRecord = { ciphertext: Uint8Array<ArrayBuffer>; iv: Hex; ciphertextHash: Hex };

function bytes(value: Hex, length: number) {
  if (!/^0x[0-9a-f]+$/i.test(value) || value.length !== length * 2 + 2) throw new Error('Invalid encoded length');
  return new Uint8Array(hexToBytes(value));
}

function contextBytes(context: RecordContext, purpose: string, recipient?: Hex) {
  if (!context.recordId || context.recordId.length > 128) throw new Error('Invalid record ID');
  return encoder.encode(JSON.stringify([namespace, purpose, getAddress(context.patient), context.recordId, recipient]));
}

async function derive(secret: Uint8Array, info: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey('raw', new Uint8Array(secret), 'HKDF', false, ['deriveBits']);
  const params = { name: 'HKDF', hash: 'SHA-256', salt: encoder.encode(namespace), info };
  return new Uint8Array(await crypto.subtle.deriveBits(params, material, 256));
}

export function walletKeyMessage(wallet: Address) {
  return [namespace, 'Derive my private record encryption key.', getAddress(wallet)].join('\n');
}

export async function deriveWalletKey(wallet: Address, signature: Hex) {
  const privateKey = await derive(bytes(signature, 65), encoder.encode(walletKeyMessage(wallet)));
  return { privateKey, publicKey: bytesToHex(x25519.getPublicKey(privateKey)) };
}

async function aesKey(raw: Uint8Array) {
  if (raw.length !== 32) throw new Error('Invalid record key');
  return crypto.subtle.importKey('raw', new Uint8Array(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function encrypt(data: Uint8Array<ArrayBuffer>, key: Uint8Array, additionalData: Uint8Array<ArrayBuffer>) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const buffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, await aesKey(key), data);
  return { data: new Uint8Array(buffer), iv: bytesToHex(iv) };
}

export async function encryptRecord(context: RecordContext, plaintext: Uint8Array<ArrayBuffer>) {
  if (plaintext.length > maxPlaintextBytes) throw new Error('Record exceeds 10 MiB');
  const recordKey = crypto.getRandomValues(new Uint8Array(32));
  const { data: ciphertext, iv } = await encrypt(plaintext, recordKey, contextBytes(context, 'record'));
  const ciphertextHash = bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', ciphertext)));
  return { recordKey, record: { ciphertext, iv, ciphertextHash } };
}

export async function decryptRecord(context: RecordContext, record: EncryptedRecord, recordKey: Uint8Array) {
  if (record.ciphertext.length > maxPlaintextBytes + 16) throw new Error('Ciphertext exceeds size limit');
  const digest = bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', record.ciphertext)));
  if (digest !== record.ciphertextHash) throw new Error('Ciphertext hash mismatch');
  const algorithm = { name: 'AES-GCM', iv: bytes(record.iv, 12), additionalData: contextBytes(context, 'record') };
  return new Uint8Array(await crypto.subtle.decrypt(algorithm, await aesKey(recordKey), record.ciphertext));
}

async function wrappingKey(secret: Uint8Array, peer: Hex, aad: Uint8Array<ArrayBuffer>) {
  const shared = x25519.getSharedSecret(secret, bytes(peer, 32));
  try {
    return await derive(shared, aad);
  } finally {
    shared.fill(0);
  }
}

export async function wrapRecordKey(context: RecordContext, recordKey: Uint8Array<ArrayBuffer>, recipient: Hex): Promise<WrappedKey> {
  if (recordKey.length !== 32) throw new Error('Invalid record key');
  const ephemeral = x25519.keygen();
  const aad = contextBytes(context, 'wrap', bytesToHex(bytes(recipient, 32)));
  try {
    const key = await wrappingKey(ephemeral.secretKey, recipient, aad);
    try {
      const { data, iv } = await encrypt(recordKey, key, aad);
      return { ephemeralPublicKey: bytesToHex(ephemeral.publicKey), wrappedKey: bytesToHex(data), iv };
    } finally {
      key.fill(0);
    }
  } finally {
    ephemeral.secretKey.fill(0);
  }
}

export async function unwrapRecordKey(context: RecordContext, wrapped: WrappedKey, privateKey: Uint8Array) {
  const aad = contextBytes(context, 'wrap', bytesToHex(x25519.getPublicKey(privateKey)));
  const key = await wrappingKey(privateKey, wrapped.ephemeralPublicKey, aad);
  try {
    const algorithm = { name: 'AES-GCM', iv: bytes(wrapped.iv, 12), additionalData: aad };
    return new Uint8Array(await crypto.subtle.decrypt(algorithm, await aesKey(key), bytes(wrapped.wrappedKey, 48)));
  } finally {
    key.fill(0);
  }
}

import { createWalletClient, custom, isAddressEqual, parseEventLogs } from 'viem';
import type { Address, EIP1193Provider, Hex } from 'viem';
import { baseSepolia } from 'viem/chains';
import { decryptRecord, encryptRecord, maxPlaintextBytes, unwrapRecordKey, wrapRecordKey } from './record-crypto';
import type { WrappedKey } from './record-crypto';
import { chainClient, registry, unlockWalletKey } from './wallet-encryption';

export type OwnerRecord = {
  id: string; category: string; createdAt: string; ciphertextHash: Hex; confirmed: boolean;
};
type Download = {
  id: string; category: string; ciphertext: string; ciphertextHash: Hex; transactionHash: Hex; iv: Hex; key: WrappedKey;
};

export class OwnerRecords {
  constructor(private readonly api: string, private readonly provider: EIP1193Provider, private readonly account: Address) {}

  private async request(path = '', init?: RequestInit) {
    const response = await fetch(new URL('/records' + path, this.api), {
      ...init, credentials: 'include', cache: 'no-store',
    });
    if (!response.ok) throw new Error('Records request failed (' + response.status + ')');
    return response;
  }

  async upload(file: File, category: string) {
    if (file.size > maxPlaintextBytes) throw new Error('Record exceeds 10 MiB');
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(category)) throw new Error('Invalid category');
    const id = crypto.randomUUID();
    const context = { patient: this.account, recordId: id };
    const identity = await unlockWalletKey(this.provider, this.account);
    try {
      const { record, recordKey } = await encryptRecord(context, new Uint8Array(await file.arrayBuffer()));
      try {
        const key = await wrapRecordKey(context, recordKey, identity.publicKey);
        const form = new FormData();
        form.set('file', new Blob([record.ciphertext], { type: 'application/octet-stream' }), 'record.bin');
        for (const [name, value] of Object.entries({
          id, category, ciphertextHash: record.ciphertextHash, iv: record.iv,
          wrappedKey: key.wrappedKey, ephemeralPublicKey: key.ephemeralPublicKey, keyIv: key.iv,
        })) form.set(name, value);
        await this.request('', { method: 'POST', body: form });
        return { id, ciphertextHash: record.ciphertextHash };
      } finally {
        recordKey.fill(0);
      }
    } finally {
      identity.privateKey.fill(0);
    }
  }

  async anchor(ciphertextHash: Hex) {
    const client = chainClient(this.provider);
    if (await client.getChainId() !== baseSepolia.id) throw new Error('Select Base Sepolia');
    const signer = createWalletClient({ account: this.account, chain: baseSepolia, transport: custom(this.provider) });
    const registered = await client.readContract({
      ...registry, functionName: 'registeredPatient', args: [this.account],
    });
    if (!registered) {
      const registration = await signer.writeContract({ ...registry, functionName: 'registerPatient' });
      if ((await client.waitForTransactionReceipt({ hash: registration })).status !== 'success') {
        throw new Error('On-chain registration failed');
      }
    }
    const hash = await signer.writeContract({
      ...registry, functionName: 'addRecord', args: [this.account, ciphertextHash],
    });
    if ((await client.waitForTransactionReceipt({ hash })).status !== 'success') throw new Error('Record anchoring failed');
    return hash;
  }

  async list(): Promise<OwnerRecord[]> {
    return (await this.request()).json();
  }

  async download(id: string) {
    const record: Download = await (await this.request('/' + encodeURIComponent(id))).json();
    if (record.id !== id) throw new Error('Record ID mismatch');
    const client = chainClient(this.provider);
    if (await client.getChainId() !== baseSepolia.id) throw new Error('Select Base Sepolia');
    const receipt = await client.getTransactionReceipt({ hash: record.transactionHash });
    const logs = parseEventLogs({ abi: registry.abi, eventName: 'RecordAdded', logs: receipt.logs });
    if (receipt.status !== 'success' || !logs.some(({ address, args }) =>
      isAddressEqual(address, registry.address) && isAddressEqual(args.patient, this.account) &&
      isAddressEqual(args.author, this.account) && args.ciphertextHash === record.ciphertextHash
    )) throw new Error('Record does not match a registry event');
    const context = { patient: this.account, recordId: id };
    const identity = await unlockWalletKey(this.provider, this.account);
    try {
      const key = await unwrapRecordKey(context, record.key, identity.privateKey);
      try {
        if (record.ciphertext.length > 4 * Math.ceil((maxPlaintextBytes + 16) / 3)) {
          throw new Error('Ciphertext exceeds size limit');
        }
        const ciphertext = Uint8Array.from(atob(record.ciphertext), (byte) => byte.charCodeAt(0));
        return await decryptRecord(context, { ...record, ciphertext }, key);
      } finally {
        key.fill(0);
      }
    } finally {
      identity.privateKey.fill(0);
    }
  }

  async remove(id: string) {
    await this.request('/' + encodeURIComponent(id), { method: 'DELETE' });
  }
}

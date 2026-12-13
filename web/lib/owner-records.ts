import { createWalletClient, custom, isAddressEqual, parseEventLogs } from 'viem';
import type { Address, EIP1193Provider, Hex } from 'viem';
import { baseSepolia } from 'viem/chains';
import { decryptRecord, encryptRecord, maxPlaintextBytes, unwrapRecordKey, wrapRecordKey } from './record-crypto';
import type { WrappedKey } from './record-crypto';
import { chainClient, readRecipientKey, registry, unlockWalletKey } from './wallet-encryption';

export type OwnerRecord = {
  id: string; category: string; createdAt: string; ciphertextHash: Hex; confirmed: boolean;
};
type Download = {
  id: string; category: string; ciphertext: string; ciphertextHash: Hex; transactionHash: Hex;
  iv: Hex; key: WrappedKey; author: Address;
};

export class OwnerRecords {
  constructor(private readonly api: string, private readonly provider: EIP1193Provider, private readonly account: Address) {}

  private async request(path = '', init?: RequestInit) {
    const response = await fetch(new URL('/records' + path, this.api), {
      ...init, credentials: 'include', cache: 'no-store',
    });
    if (!response.ok) throw new Error('Records request failed (' + response.status + ')', { cause: response.status });
    return response;
  }

  async upload(file: File, category: string, patient: Address = this.account, id = crypto.randomUUID().toString()) {
    if (file.size > maxPlaintextBytes) throw new Error('Record exceeds 10 MiB');
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(category)) throw new Error('Invalid category');
    const context = { patient, recordId: id };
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
        if (!isAddressEqual(patient, this.account)) {
          const patientKey = await readRecipientKey(this.provider, patient);
          const wrapped = await wrapRecordKey(context, recordKey, patientKey);
          form.set('patient', patient);
          form.set('patientWrappedKey', wrapped.wrappedKey);
          form.set('patientEphemeralPublicKey', wrapped.ephemeralPublicKey);
          form.set('patientKeyIv', wrapped.iv);
        }
        await this.request('', { method: 'POST', body: form });
        return { id, patient, ciphertextHash: record.ciphertextHash };
      } finally {
        recordKey.fill(0);
      }
    } finally {
      identity.privateKey.fill(0);
    }
  }

  private async registerPatientIfNeeded() {
    const client = chainClient(this.provider);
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
  }

  async anchor(ciphertextHash: Hex, patient: Address = this.account) {
    const client = chainClient(this.provider);
    if (await client.getChainId() !== baseSepolia.id) throw new Error('Select Base Sepolia');
    const signer = createWalletClient({ account: this.account, chain: baseSepolia, transport: custom(this.provider) });
    if (isAddressEqual(patient, this.account)) await this.registerPatientIfNeeded();
    const hash = await signer.writeContract({
      ...registry, functionName: 'addRecord', args: [patient, ciphertextHash],
    });
    if ((await client.waitForTransactionReceipt({ hash })).status !== 'success') throw new Error('Record anchoring failed');
    return hash;
  }

  async applyDoctor() {
    const client = chainClient(this.provider);
    if (await client.getChainId() !== baseSepolia.id) throw new Error('Select Base Sepolia');
    const status = await client.readContract({ ...registry, functionName: 'doctorStatus', args: [this.account] });
    if (status !== 0) return;
    const signer = createWalletClient({ account: this.account, chain: baseSepolia, transport: custom(this.provider) });
    const hash = await signer.writeContract({ ...registry, functionName: 'applyDoctor' });
    if ((await client.waitForTransactionReceipt({ hash })).status !== 'success') throw new Error('Doctor application failed');
  }

  async reviewDoctor(doctor: Address, approve: boolean) {
    const client = chainClient(this.provider);
    if (await client.getChainId() !== baseSepolia.id) throw new Error('Select Base Sepolia');
    const signer = createWalletClient({ account: this.account, chain: baseSepolia, transport: custom(this.provider) });
    const hash = await signer.writeContract({
      ...registry, functionName: approve ? 'verifyDoctor' : 'suspendDoctor', args: [doctor],
    });
    if ((await client.waitForTransactionReceipt({ hash })).status !== 'success') throw new Error('Doctor review failed');
  }

  async patients(after?: Address): Promise<{ patients: Address[]; nextCursor: Address | null }> {
    const url = new URL('/doctor/patients', this.api);
    if (after) url.searchParams.set('after', after);
    const response = await fetch(url, { credentials: 'include', cache: 'no-store' });
    if (!response.ok) throw new Error('Patient list unavailable (' + response.status + ')');
    return response.json();
  }

  async publishKey() {
    const identity = await unlockWalletKey(this.provider, this.account);
    identity.privateKey.fill(0);
  }

  async saveDownload(id: string, patient: Address = this.account) {
    const data = await this.download(id, patient);
    const url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = id + '.bin';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async list(patient?: Address): Promise<OwnerRecord[]> {
    return (await this.request(patient ? '?patient=' + patient : '')).json();
  }

  private async verifiedRecord(id: string, patient: Address) {
    const record: Download = await (await this.request('/' + encodeURIComponent(id) + '?patient=' + patient)).json();
    if (record.id !== id) throw new Error('Record ID mismatch');
    const client = chainClient(this.provider);
    if (await client.getChainId() !== baseSepolia.id) throw new Error('Select Base Sepolia');
    const receipt = await client.getTransactionReceipt({ hash: record.transactionHash });
    const logs = parseEventLogs({ abi: registry.abi, eventName: 'RecordAdded', logs: receipt.logs });
    if (receipt.status !== 'success' || !logs.some(({ address, args }) =>
      isAddressEqual(address, registry.address) && isAddressEqual(args.patient, patient) &&
      isAddressEqual(args.author, record.author) && args.ciphertextHash === record.ciphertextHash
    )) throw new Error('Record does not match a registry event');
    return record;
  }

  async download(id: string, patient: Address = this.account) {
    const record = await this.verifiedRecord(id, patient);
    const context = { patient, recordId: id };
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

  async shareKey(id: string, doctor: Address) {
    const record = await this.verifiedRecord(id, this.account);
    const context = { patient: this.account, recordId: id };
    const recipient = await readRecipientKey(this.provider, doctor);
    const identity = await unlockWalletKey(this.provider, this.account);
    try {
      const key = await unwrapRecordKey(context, record.key, identity.privateKey);
      try {
        const wrapped = await wrapRecordKey(context, key, recipient);
        await this.request('/' + encodeURIComponent(id) + '/keys/' + doctor, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(wrapped),
        });
      } finally {
        key.fill(0);
      }
    } finally {
      identity.privateKey.fill(0);
    }
  }

  async grant(doctor: Address, expiresAt: bigint) {
    const client = chainClient(this.provider);
    if (await client.getChainId() !== baseSepolia.id) throw new Error('Select Base Sepolia');
    const signer = createWalletClient({ account: this.account, chain: baseSepolia, transport: custom(this.provider) });
    await this.registerPatientIfNeeded();
    const hash = await signer.writeContract({ ...registry, functionName: 'grantAccess', args: [doctor, expiresAt] });
    if ((await client.waitForTransactionReceipt({ hash })).status !== 'success') throw new Error('Grant failed');
    return hash;
  }

  async revoke(doctor: Address) {
    const client = chainClient(this.provider);
    if (await client.getChainId() !== baseSepolia.id) throw new Error('Select Base Sepolia');
    const signer = createWalletClient({ account: this.account, chain: baseSepolia, transport: custom(this.provider) });
    const hash = await signer.writeContract({ ...registry, functionName: 'revokeAccess', args: [doctor] });
    if ((await client.waitForTransactionReceipt({ hash })).status !== 'success') throw new Error('Revocation failed');
    try {
      await this.removeSharedKeys(doctor);
    } catch {
      throw new Error('Access revoked. Use Clean up inactive keys to finish removing shared keys.');
    }
    return hash;
  }

  async removeSharedKeys(doctor: Address) {
    await this.request('/keys/' + doctor, { method: 'DELETE' });
  }

  async remove(id: string) {
    await this.request('/' + encodeURIComponent(id), { method: 'DELETE' });
  }
}

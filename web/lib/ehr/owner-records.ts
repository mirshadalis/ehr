import { ApiError, apiUrl, describeApiStatus } from "./api-url";
import { createWalletClient, custom, isAddressEqual, parseEventLogs } from "viem";
import type { Address, EIP1193Provider, Hex } from "viem";
import { baseSepolia } from "viem/chains";
import {
  decryptRecord,
  encryptRecord,
  maxPlaintextBytes,
  unwrapRecordKey,
  wrapRecordKey,
} from "./record-crypto";
import type { WrappedKey } from "./record-crypto";
import { validateClinicalFileBytes } from "./file-validation";
import {
  detectDocumentPreview,
  extensionForMime,
  triggerBlobDownload,
} from "./preview-detect";
import type { DecryptedPreview } from "./preview-detect";
import { chainClient, readRecipientKey, registry, unlockWalletKey } from "./wallet-encryption";

export type { DecryptedPreview };

export type OwnerRecord = {
  id: string;
  category: string;
  createdAt: string;
  ciphertextHash: Hex;
  confirmed: boolean;
  author?: Address;
};

type DownloadPayload = {
  id: string;
  category: string;
  ciphertext: string;
  ciphertextHash: Hex;
  transactionHash: Hex;
  iv: Hex;
  key: WrappedKey;
  author: Address;
};

export class OwnerRecords {
  constructor(
    private readonly provider: EIP1193Provider,
    private readonly account: Address,
  ) {}

  private async request(path = "", init?: RequestInit) {
    const response = await fetch(apiUrl("/records" + path), {
      ...init,
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) {
      let detail: string | undefined;
      try {
        const body = (await response.json()) as { message?: string; error?: string };
        detail = typeof body.message === "string" ? body.message : body.error;
      } catch {
        // Ignore non-JSON error
      }
      throw new ApiError(
        detail || describeApiStatus(response.status, "Records request failed"),
        response.status,
      );
    }
    return response;
  }

  async upload(
    file: File,
    category: string,
    patient: Address = this.account,
    id = crypto.randomUUID().toString(),
  ) {
    const fileCheck = await validateClinicalFileBytes(file);
    if (!fileCheck.valid) throw new Error(fileCheck.error);
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(category)) {
      throw new Error("Category must be 1–64 letters, numbers, hyphens, or underscores");
    }
    const context = { patient, recordId: id };
    const identity = await unlockWalletKey(this.provider, this.account);
    try {
      const { record, recordKey } = await encryptRecord(
        context,
        new Uint8Array(await file.arrayBuffer()),
      );
      try {
        const key = await wrapRecordKey(context, recordKey, identity.publicKey);
        const form = new FormData();
        form.set(
          "file",
          new Blob([record.ciphertext], { type: "application/octet-stream" }),
          "record.bin",
        );
        for (const [name, value] of Object.entries({
          id,
          category,
          ciphertextHash: record.ciphertextHash,
          iv: record.iv,
          wrappedKey: key.wrappedKey,
          ephemeralPublicKey: key.ephemeralPublicKey,
          keyIv: key.iv,
        })) {
          form.set(name, value);
        }
        if (!isAddressEqual(patient, this.account)) {
          const patientKey = await readRecipientKey(this.provider, patient);
          const wrapped = await wrapRecordKey(context, recordKey, patientKey);
          form.set("patient", patient);
          form.set("patientWrappedKey", wrapped.wrappedKey);
          form.set("patientEphemeralPublicKey", wrapped.ephemeralPublicKey);
          form.set("patientKeyIv", wrapped.iv);
        }
        await this.request("", { method: "POST", body: form });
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
    const signer = createWalletClient({
      account: this.account,
      chain: baseSepolia,
      transport: custom(this.provider),
    });
    const registered = await client.readContract({
      ...registry,
      functionName: "registeredPatient",
      args: [this.account],
    });
    if (!registered) {
      const registration = await signer.writeContract({
        ...registry,
        functionName: "registerPatient",
      });
      if ((await client.waitForTransactionReceipt({ hash: registration })).status !== "success") {
        throw new Error("On-chain registration failed");
      }
    }
  }

  async anchor(
    ciphertextHash: Hex,
    patient: Address = this.account,
    onSubmitted?: (txHash: Hex) => void,
  ): Promise<Hex> {
    const client = chainClient(this.provider);
    if ((await client.getChainId()) !== baseSepolia.id) {
      throw new Error("Select Base Sepolia");
    }
    const signer = createWalletClient({
      account: this.account,
      chain: baseSepolia,
      transport: custom(this.provider),
    });
    if (isAddressEqual(patient, this.account)) await this.registerPatientIfNeeded();
    const hash = await signer.writeContract({
      ...registry,
      functionName: "addRecord",
      args: [patient, ciphertextHash],
    });
    onSubmitted?.(hash);
    if ((await client.waitForTransactionReceipt({ hash })).status !== "success") {
      throw new Error("Record anchoring failed");
    }
    return hash;
  }

  async applyDoctor(): Promise<Hex | null> {
    const client = chainClient(this.provider);
    if ((await client.getChainId()) !== baseSepolia.id) {
      throw new Error("Select Base Sepolia");
    }
    const status = await client.readContract({
      ...registry,
      functionName: "doctorStatus",
      args: [this.account],
    });
    if (status !== 0) return null;
    const signer = createWalletClient({
      account: this.account,
      chain: baseSepolia,
      transport: custom(this.provider),
    });
    const hash = await signer.writeContract({ ...registry, functionName: "applyDoctor" });
    if ((await client.waitForTransactionReceipt({ hash })).status !== "success") {
      throw new Error("Doctor application failed");
    }
    return hash;
  }

  async reviewDoctor(doctor: Address, approve: boolean): Promise<Hex> {
    const client = chainClient(this.provider);
    if ((await client.getChainId()) !== baseSepolia.id) {
      throw new Error("Select Base Sepolia");
    }
    const signer = createWalletClient({
      account: this.account,
      chain: baseSepolia,
      transport: custom(this.provider),
    });
    const hash = await signer.writeContract({
      ...registry,
      functionName: approve ? "verifyDoctor" : "suspendDoctor",
      args: [doctor],
    });
    if ((await client.waitForTransactionReceipt({ hash })).status !== "success") {
      throw new Error("Doctor review failed");
    }
    return hash;
  }

  async patients(after?: Address): Promise<{ patients: Address[]; nextCursor: Address | null }> {
    const url = apiUrl("/doctor/patients" + (after ? "?" + new URLSearchParams({ after }) : ""));
    const response = await fetch(url, { credentials: "include", cache: "no-store" });
    if (!response.ok) {
      throw new ApiError(
        describeApiStatus(response.status, "Patient list unavailable"),
        response.status,
      );
    }
    return response.json();
  }

  async publishKey() {
    const identity = await unlockWalletKey(this.provider, this.account);
    const pub = identity.publicKey;
    identity.privateKey.fill(0);
    return pub;
  }

  async saveDownload(id: string, patient: Address = this.account) {
    const preview = await this.preview(id, patient);
    try {
      const ext = extensionForMime(preview.mimeType, preview.kind);
      const fileName = preview.fileName ?? `${preview.category}-${id.slice(0, 8)}${ext}`;
      triggerBlobDownload(preview.bytes, fileName, preview.mimeType);
    } finally {
      if (preview.objectUrl) URL.revokeObjectURL(preview.objectUrl);
    }
  }

  async preview(id: string, patient: Address = this.account): Promise<DecryptedPreview> {
    const record = await this.verifiedRecord(id, patient);
    const context = { patient, recordId: id };
    const identity = await unlockWalletKey(this.provider, this.account);
    try {
      const key = await unwrapRecordKey(context, record.key, identity.privateKey);
      try {
        if (record.ciphertext.length > 4 * Math.ceil((maxPlaintextBytes + 16) / 3)) {
          throw new Error("Ciphertext exceeds size limit");
        }
        const ciphertext = Uint8Array.from(atob(record.ciphertext), (byte) => byte.charCodeAt(0));
        const plaintext = await decryptRecord(context, { ...record, ciphertext }, key);
        return detectDocumentPreview({
          id: record.id,
          category: record.category,
          bytes: plaintext,
          transactionHash: record.transactionHash,
          author: record.author,
        });
      } finally {
        key.fill(0);
      }
    } finally {
      identity.privateKey.fill(0);
    }
  }

  async list(patient?: Address): Promise<OwnerRecord[]> {
    return (await this.request(patient ? "?patient=" + patient : "")).json();
  }

  private async verifiedRecord(id: string, patient: Address): Promise<DownloadPayload> {
    const record: DownloadPayload = await (
      await this.request("/" + encodeURIComponent(id) + "?patient=" + patient)
    ).json();
    if (record.id !== id) throw new Error("Record ID mismatch");
    const client = chainClient(this.provider);
    if ((await client.getChainId()) !== baseSepolia.id) {
      throw new Error("Select Base Sepolia");
    }
    const receipt = await client.getTransactionReceipt({ hash: record.transactionHash });
    const logs = parseEventLogs({ abi: registry.abi, eventName: "RecordAdded", logs: receipt.logs });
    if (
      receipt.status !== "success" ||
      !logs.some(
        ({ address, args }) =>
          isAddressEqual(address, registry.address) &&
          isAddressEqual(args.patient, patient) &&
          isAddressEqual(args.author, record.author) &&
          args.ciphertextHash === record.ciphertextHash,
      )
    ) {
      throw new Error("Record does not match a registry event");
    }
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
          throw new Error("Ciphertext exceeds size limit");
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
        await this.request("/" + encodeURIComponent(id) + "/keys/" + doctor, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(wrapped),
        });
      } finally {
        key.fill(0);
      }
    } finally {
      identity.privateKey.fill(0);
    }
  }

  async grant(doctor: Address, expiresAt: bigint): Promise<Hex> {
    const client = chainClient(this.provider);
    if ((await client.getChainId()) !== baseSepolia.id) {
      throw new Error("Select Base Sepolia");
    }
    const signer = createWalletClient({
      account: this.account,
      chain: baseSepolia,
      transport: custom(this.provider),
    });
    await this.registerPatientIfNeeded();
    const hash = await signer.writeContract({
      ...registry,
      functionName: "grantAccess",
      args: [doctor, expiresAt],
    });
    if ((await client.waitForTransactionReceipt({ hash })).status !== "success") {
      throw new Error("Grant failed");
    }
    return hash;
  }

  async revoke(doctor: Address): Promise<Hex> {
    const client = chainClient(this.provider);
    if ((await client.getChainId()) !== baseSepolia.id) {
      throw new Error("Select Base Sepolia");
    }
    const signer = createWalletClient({
      account: this.account,
      chain: baseSepolia,
      transport: custom(this.provider),
    });
    const hash = await signer.writeContract({
      ...registry,
      functionName: "revokeAccess",
      args: [doctor],
    });
    if ((await client.waitForTransactionReceipt({ hash })).status !== "success") {
      throw new Error("Revocation failed");
    }
    try {
      await this.removeSharedKeys(doctor);
    } catch {
      throw new Error(
        "Access revoked on-chain, but shared key cleanup failed. Use Clean up inactive keys to retry.",
      );
    }
    return hash;
  }

  async removeSharedKeys(doctor: Address) {
    await this.request("/keys/" + doctor, { method: "DELETE" });
  }

  async remove(id: string) {
    await this.request("/" + encodeURIComponent(id), { method: "DELETE" });
  }
}

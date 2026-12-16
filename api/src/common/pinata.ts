import { createHash } from 'node:crypto';

const maxCiphertextBytes = 10 * 1024 * 1024 + 16;
const cidV1 = /^b[a-z2-7]{20,120}$/;
const fileId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type Pin = { id: string; cid: string };

export class PinataStorage {
  private readonly gateway: URL;
  private readonly jwt: string;
  private readonly request: typeof fetch;

  constructor(jwt: string, gateway: string, request: typeof fetch = fetch) {
    if (!jwt) throw new Error('PINATA_JWT is required');
    this.gateway = new URL(gateway);
    if (this.gateway.protocol !== 'https:' || this.gateway.username || this.gateway.password) {
      throw new Error('Pinata gateway must be an HTTPS origin');
    }
    this.jwt = jwt;
    this.request = request;
  }

  async upload(ciphertext: Uint8Array<ArrayBuffer>, expectedHash: string): Promise<Pin> {
    if (ciphertext.length < 16 || ciphertext.length > maxCiphertextBytes) throw new Error('Invalid ciphertext size');
    this.checkHash(ciphertext, expectedHash);
    const body = new FormData();
    body.set('network', 'public');
    body.set('cid_version', 'v1');
    body.set('file', new Blob([ciphertext], { type: 'application/octet-stream' }), 'record.bin');
    const response = await this.request('https://uploads.pinata.cloud/v3/files', {
      method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(60_000),
      headers: { Authorization: 'Bearer ' + this.jwt },
    });
    if (!response.ok) throw new Error('Pinata upload failed (' + response.status + ')');
    const { data } = await response.json();
    if (!fileId.test(data?.id) || !cidV1.test(data?.cid)) throw new Error('Invalid Pinata file receipt');
    return { id: data.id, cid: data.cid };
  }

  async download(cid: string, expectedHash: string) {
    if (!cidV1.test(cid)) throw new Error('Invalid CID');
    const response = await this.request(new URL('/ipfs/' + cid, this.gateway), {
      redirect: 'error', signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok || !response.body) throw new Error('Pinata download failed (' + response.status + ')');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > maxCiphertextBytes) {
          await reader.cancel();
          throw new Error('Ciphertext exceeds size limit');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    if (total < 16) throw new Error('Invalid ciphertext size');
    const ciphertext = Buffer.concat(chunks, total);
    this.checkHash(ciphertext, expectedHash);
    return ciphertext;
  }

  async unpin(id: string) {
    if (!fileId.test(id)) throw new Error('Invalid Pinata file ID');
    const response = await this.request('https://api.pinata.cloud/v3/files/public/' + id, {
      method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { Authorization: 'Bearer ' + this.jwt },
    });
    if (!response.ok && response.status !== 404) throw new Error('Pinata deletion failed (' + response.status + ')');
  }

  private checkHash(ciphertext: Uint8Array, expected: string) {
    if ('0x' + createHash('sha256').update(ciphertext).digest('hex') !== expected) {
      throw new Error('Ciphertext hash mismatch');
    }
  }
}

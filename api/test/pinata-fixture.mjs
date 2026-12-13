import { randomUUID } from 'node:crypto';

// Keep synthetic uploads in the child API process for the duration of the test.
const gateway = 'https://records.invalid/ipfs/' + 'b'.repeat(32);
const pinId = randomUUID();
const request = globalThis.fetch;
let ciphertext;
globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (url === 'https://uploads.pinata.cloud/v3/files') {
    ciphertext = await init.body.get('file').arrayBuffer();
    return Response.json({ data: { id: pinId, cid: 'b'.repeat(32) } });
  }
  if (url === 'https://api.pinata.cloud/v3/files/public?limit=1') return Response.json({ data: { files: [] } });
  if (url === gateway && ciphertext) return new Response(ciphertext);
  if (url === 'https://api.pinata.cloud/v3/files/public/' + pinId && init?.method === 'DELETE') {
    ciphertext = undefined;
    return new Response(null, { status: 204 });
  }
  return request(input, init);
};

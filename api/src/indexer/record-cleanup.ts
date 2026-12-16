import type { Pool } from 'pg';
import type { PinataStorage } from '../common/pinata.js';

// Use the indexed block's timestamp. A stalled indexer must never age out an already anchored upload.
export async function cleanExpiredRecords(
  db: Pool, storage: PinataStorage, chainId: number, registry: string, indexedBlock: bigint, indexedAt: Date,
) {
  await db.query(
    `UPDATE records r SET deleted_at = statement_timestamp()
     WHERE r.deleted_at IS NULL AND r.created_at < $4::timestamptz - interval '24 hours'
       AND EXISTS (
         SELECT 1 FROM indexer_state s WHERE s.chain_id = $1 AND s.contract = $2 AND s.last_block >= $3
       )
       AND NOT EXISTS (
         SELECT 1 FROM chain_events e
         WHERE e.chain_id = $1 AND e.contract = $2 AND e.name = 'RecordAdded'
           AND lower(e.data->>'patient') = r.owner_wallet AND lower(e.data->>'author') = r.author_wallet
           AND e.data->>'ciphertextHash' = r.ciphertext_hash
       )`, [chainId, registry, indexedBlock.toString(), indexedAt],
  );
  await db.query(
    'DELETE FROM record_keys k USING records r WHERE r.id = k.record_id AND r.deleted_at IS NOT NULL',
  );
  const { rows } = await db.query<{ id: string; pin_id: string }>(
    `SELECT id, pin_id FROM records WHERE deleted_at IS NOT NULL AND pin_id IS NOT NULL
     ORDER BY deleted_at LIMIT 25`,
  );
  let failures = 0;
  for (const item of rows) {
    try {
      await storage.unpin(item.pin_id);
      await db.query('UPDATE records SET pin_id = NULL, cid = NULL WHERE id = $1 AND pin_id = $2', [item.id, item.pin_id]);
    } catch {
      failures++;
    }
  }
  return failures;
}

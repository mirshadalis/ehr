import type { Pool } from 'pg';

export async function reconcileDoctorStatuses(db: Pool, chainId: number, registry: string) {
  await db.query(
    `WITH latest AS (
       SELECT DISTINCT ON (lower(data->>'doctor')) lower(data->>'doctor') AS wallet,
         (CASE name WHEN 'DoctorVerified' THEN 'ACTIVE' WHEN 'DoctorSuspended' THEN 'SUSPENDED'
           ELSE 'PENDING' END)::"UserStatus" AS status
       FROM chain_events WHERE chain_id = $1 AND contract = $2
         AND name IN ('DoctorApplied', 'DoctorVerified', 'DoctorSuspended')
       ORDER BY lower(data->>'doctor'), block_number DESC, log_index DESC
     )
     UPDATE users u SET status = latest.status, updated_at = now()
     FROM latest WHERE u.wallet = latest.wallet AND u.role = 'DOCTOR' AND u.status IS DISTINCT FROM latest.status`,
    [chainId, registry.toLowerCase()],
  );
}

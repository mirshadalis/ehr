# Frontend behavior and backend integration

This handoff describes the working EHR backend and expected site behavior. Use it with the existing web code and your chosen visual design. Use synthetic records and Base Sepolia test ETH during integration.

## Integration links

- [Staging API](https://ehr-api-staging.vercel.app/)
- [OpenAPI viewer](https://ehr-api-staging.vercel.app/docs)
- [OpenAPI JSON](https://ehr-api-staging.vercel.app/docs-json)
- [Staging health](https://ehr-api-staging.vercel.app/health)
- Chain ID 84532, Base Sepolia.
- Contract addresses, deployment blocks and legacy escrow addresses are in [contracts/abi/base-sepolia.json](contracts/abi/base-sepolia.json).
- Use the checked-in [registry ABI](contracts/abi/EHRRegistry.json) and [escrow ABI](contracts/abi/ConsultationEscrow.json). Preserve the distinction between the registry, active escrow and historical escrows.

The registered wallet, profile status, on-chain roles, access grants and record keys determine permissions. The UI should show the actions a user is eligible for. The API and contracts enforce access independently of what the UI shows.

## Origin and session transport

Make browser requests to same-origin `/api/*`. Configure the frontend host to forward `/api/example` to `https://ehr-api-staging.vercel.app/example`, preserving the original query string, method, request body, browser Origin, Cookie and response Set-Cookie headers. Preserve status codes and avoid caching session or record responses. Set `NEXT_PUBLIC_API_ORIGIN=/api` if reusing the current Next.js app and its API URL helper.

Send the actual frontend preview HTTPS URL to the backend maintainer once it exists. The API's `WEB_ORIGIN` must match the frontend origin exactly for sign-in and other protected writes. A changing preview hostname needs a matching configuration or a stable preview alias. The backend's current default origin is its own staging host.

Use fetch with `credentials: 'include'`. The browser manages HttpOnly session cookies. Keep wallet private keys, decryption keys, record contents and encryption signatures out of browser storage, logs, analytics and API requests. The SIWE signature is sent only to the authentication endpoint.

## Connect wallet and sign in

1. Offer **Connect wallet** when signed out. Support an injected EIP-1193 wallet and show a clear wallet-unavailable state.
2. Request Base Sepolia when the wallet is on a different network. If the user declines, keep the page usable with a retry action and disable chain writes.
3. Request `GET /auth/nonce?wallet=<address>`. The result is `{ message }` and the API sets a challenge cookie.
4. Ask the wallet to sign the exact returned message. Send `POST /auth/verify` with JSON `{ message, signature }` using the same browser and origin. A nonce expires after five minutes and can be used once. Request a fresh challenge for a retry.
5. Read `GET /me` to restore session state and load the wallet's profile. A profile may be missing even when the session exists. A session lasts up to 24 hours.
6. Sign out through `POST /auth/logout` and clear cached data and decrypted previews. On wallet account change, clear identity-bound state and require a new sign-in. On chain change, recheck network eligibility. If wallet and signed-in account differ, block private actions until they match.

Use distinct copy for a sign-in signature, an encryption-key signature and a paid on-chain transaction. Show which wallet is active and what the next approval does.

## Profile and navigation

| Profile | Expected site behavior |
|---|---|
| No profile | Offer patient registration or doctor application. |
| Active patient | Show own records, sharing, access history, doctor directory, appointments and optional sample vitals. |
| Pending doctor | Explain that approval is pending and offer an on-chain application action or status refresh. |
| Active doctor | Show granted patients, patient records, encryption-key publication, fees, availability and appointments. |
| Suspended doctor | Explain the status and hide restricted doctor actions. |
| Active admin | Show doctor applications, audit data and escrow disputes. The administrator dashboard uses the admin profile. On-chain approval and dispute actions require the registry admin role. |

Use `PATCH /me` with `{ role: 'PATIENT', name }` for a patient, or `{ role: 'DOCTOR', name, registrationNumber }` for an application. Names are 1 to 120 characters. Doctor registration numbers are 1 to 80 characters. The API creates pending doctor profiles. Submit `applyDoctor()` on the registry so the on-chain admin can verify the doctor. Offer retry if the profile was created but the wallet transaction was declined. Finalized approval and suspension events update the profile via the indexer. There is no public admin registration flow. `GET /doctors` supplies active doctors for selection.

## Records and encryption

Reuse [wallet-encryption.ts](web/lib/wallet-encryption.ts), [record-crypto.ts](web/lib/record-crypto.ts) and [owner-records.ts](web/lib/owner-records.ts). Their wallet-signing message, key derivation, record UUID, patient wallet and authenticated encryption context form the existing record format. Preserve this behavior so previously encrypted records remain readable.

### Upload and confirm

1. Select a category and file. Use a small synthetic file for hosted staging, ideally 1 MiB or less, to leave room for multipart requests and base64 download responses under Vercel's default 4.5 MB function payload limit.
2. Unlock the wallet-derived encryption identity in memory. Publish its public key with the registry when needed. Generate the UUID and fresh file key in the browser, encrypt the bytes, and wrap the key for the recipient. The uploaded file is ciphertext.
3. Send `POST /records` as multipart with `file`, `id`, `category`, `ciphertextHash`, `iv`, `wrappedKey`, `keyIv`, and `ephemeralPublicKey`. Let the browser set the multipart boundary. When a doctor uploads for a patient, include `patient`, `patientWrappedKey`, `patientKeyIv`, and `patientEphemeralPublicKey`. Wrap for both the author and the patient. Doctor uploads require an active on-chain grant and a published recipient key.
4. After upload, call registry `addRecord(patient, ciphertextHash)`. The patient helper handles on-chain patient registration if needed. Keep the record ID and digest in screen state. If the chain step fails, keep an anchor retry available for the existing pending record.
5. Show **Uploaded**, **Awaiting wallet**, **Transaction mined**, and **Awaiting finality** as distinct states. The record is ready to download when `GET /records` returns `confirmed: true`. Old unanchored uploads are eligible for cleanup after 24 hours of indexed chain time.

### List, download and delete

- `GET /records` lists the session wallet's records. `GET /records?patient=<address>` shows a granted patient's available records for a doctor. Rows include `id`, `category`, `createdAt`, `ciphertextHash` and `confirmed`. Show date, category, confirmation state and a retry or refresh action when relevant.
- `GET /records/:id` and its `?patient=<address>` variant return encrypted data, IV and hash, the author and anchor transaction, and the caller's wrapped key. Use the existing helper to verify the anchor, derive the wallet key and decrypt locally. A pending record, absent wrapped key or stale permissions can prevent a download.
- Keep decrypted previews in memory. Clear them on account change and sign-out and revoke object URLs once done. Keep decrypted text or files out of error messages.
- `DELETE /records/:id` is an owner operation. Confirm deletion in the UI and refresh the list. If storage cleanup fails, surface the retry.

### Share, revoke and review access

1. Choose an active doctor and future expiry. Submit registry `grantAccess(doctor, expiresAt)`, using Unix seconds.
2. Wrap the selected record key for the doctor's published encryption key. Then send `POST /records/:id/keys/:recipient` with `{ wrappedKey, ephemeralPublicKey, iv }`. A grant and record-level key sharing are distinct steps. Show which records were actually shared. Offer **Retry sharing** if the grant succeeded but the key step failed.
3. For revocation, submit registry `revokeAccess(doctor)`, then call `DELETE /records/keys/:recipient` to clean up that recipient's wrapped keys. Live grant checks block future application reads after revocation even while the history view waits for finality. A recipient may keep any file already downloaded.
4. Use `GET /access-history` to show indexed grant and revoke events and doctor download audit entries. For the doctor workspace, `GET /doctor/patients?after=<cursor>` returns `patients` and `nextCursor`. Follow the cursor when present, including when a page has few results after live access checks.

## Consultation scheduling and escrow

Reuse [appointment-wallet.ts](web/lib/appointment-wallet.ts). Treat amounts and IDs as strings or BigInt. Display Base Sepolia test ETH and show the expected wallet payment before asking for approval.

- Doctors set the on-chain fee and publish or withdraw available slots on the **active** escrow. The UI uses 30-minute boundaries and deterministic slot IDs. The replacement contract enforces a 30-minute overlap rule per doctor. Display the user's local time with the timezone, and send Unix seconds to the chain.
- Patients select a doctor and load `GET /slots?doctor=<address>`. Availability and price are indexed. Simulate booking immediately before signing so stale slots or fees fail cleanly. After payment, keep the transaction hash visible. `POST /appointments` with `{ txHash }` verifies a finalized booking for the signed-in patient. If the indexer has yet to observe it, offer refresh or re-verify the same hash. Avoid asking the user to pay twice.
- `GET /appointments` returns booked items and their latest indexed status. Identify a booking by **escrow address plus appointment ID**, because each escrow starts its own IDs. Send settlement to the escrow address in the appointment, including for historical bookings.
- States are `BOOKED`, `COMPLETED`, `CANCELLED`, `CLAIMED` and `DISPUTED`. A cancelled booking may be refundable or reopened according to the contract. A disputed booking needs an admin decision.
- A patient may complete a booked appointment. A patient can cancel at least 24 hours before the slot, or dispute before the slot plus three days. A doctor can cancel before the slot begins and can claim starting three days after the slot time. A registry admin can resolve a disputed appointment by paying the doctor or refunding the patient. Use current chain time and preflight the transaction where practical. The contract is authoritative at boundaries.
- Admin data comes from `GET /admin/doctors`, `GET /admin/users`, `GET /admin/audit` and `GET /admin/appointments/disputes`. Wallet-signed contract actions handle approvals, suspensions and dispute resolution. Refresh on finality.

## Optional vitals

The bundled Fitbit sample has synthetic-demo behavior and clearly labeled sample data. Reuse [sample-vitals.ts](web/lib/sample-vitals.ts) to analyze the record locally after decryption. Display daily steps, sleep and pulse summary without inventing measurements for missing days. A missing data point is a gap. Keep sample records and real-user concepts visibly distinct.

## Loading, errors and acceptance checks

- Show loading, empty, success and retryable error states for each data view. Disable duplicate submissions while a wallet or API operation is pending. Show a transaction hash and an explorer link for submitted transactions.
- `401` calls for reauthentication. `403` may mean role restrictions, origin mismatch or lost authorization. `404` for record download can indicate missing, inaccessible or unconfirmed data. `409` can indicate a duplicate record, already-created profile, still-active grant cleanup restriction or a booking that has yet to finalize. Check the endpoint and latest state before deciding the action.
- Show `GET /health` results per dependency. An indexer-only degraded state can leave sign-in usable while slowing confirmed records, doctor approval, appointment lists and audit history. A wallet receipt confirms that a transaction mined. It does not tell the UI that the application's index has caught up.
- Verify through the actual preview origin with synthetic data. Cover wrong network, signature rejection, expired session, onboarding, patient upload and anchor retry, confirmed decrypt/download, granted doctor read/upload, revoke, booking and one permitted settlement. Verify admin flows using a designated test admin and show graceful handling of RPC and indexer outages.
- Use [Vercel's function limit reference](https://vercel.com/docs/functions/limitations#request-body-size) when choosing staging upload sizes.

## Indexer operations for the deployer

The indexer is a background Node process. Keep one supervised worker running against the same hosted Neon database as the API. It reads finalized Base Sepolia events for the registry and both escrows and maintains checkpoints in Neon. A restart resumes from the saved checkpoints. Vercel currently serves the API, while the first catch-up is running from the local workspace.

Provide an always-on Linux host or a hosting account that supports persistent background containers. A small Docker-capable VM is enough for this architecture. The deployer can stage the current backend revision without pushing this repository to GitHub.

Build the existing API image using `docker build -t ehr-api .` and run the worker as a separate container using a private environment file on the host:

```sh
docker run -d --name ehr-indexer --restart unless-stopped \
  --env-file /secure/path/indexer.env \
  ehr-api node api/dist/indexer-runner.js
```

The private worker environment uses hosted `DATABASE_URL` (the local project's `NEON_DATABASE_URL`) and the existing `BASE_SEPOLIA_RPC_URL`. Include `PINATA_JWT` and `PINATA_GATEWAY_URL` for cleanup of unanchored records. The worker needs no signing wallet or public HTTP port. Keep secrets in the host's secret manager or a private environment file, never in the repository or frontend.

The catch-up uses 200 blocks per request by default. Set `INDEXER_BLOCKS_PER_BATCH` higher only if the chosen RPC provider supports the wider log ranges. Check container logs and `/health` for falling `lagBlocks` and eventual recovery. Use `--once` for a bounded catch-up job. Omit it for the persistent worker.

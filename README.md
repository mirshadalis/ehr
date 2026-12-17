# Blockchain EHR

A Base Sepolia demo for patient-controlled access to encrypted health records. The initial workspace contains a NestJS API, a Next.js web app, and Hardhat 3 configuration. Use synthetic data only.

## Architecture

```mermaid
flowchart LR
  Browser["Browser and wallet"]
  API["NestJS API"]
  Database[("PostgreSQL")]
  Chain["Base Sepolia registry and escrow"]
  Worker["Finalized event indexer"]
  IPFS["Pinata and IPFS"]
  Browser -->|Wallet signatures and transactions| Chain
  Browser -->|Session cookie, ciphertext and wrapped keys| API
  API -->|Live record grant checks| Chain
  API -->|Profiles, sessions, and wrapped keys| Database
  API -->|Ciphertext| IPFS
  Chain -->|Finalized logs| Worker
  Worker -->|Events and durable checkpoints| Database
```

Sign-in uses a single-use wallet challenge and an HTTP-only session cookie. The browser encrypts each record with a fresh key and wraps that key for each recipient. A doctor needs both an active on-chain grant and a wrapped key. Revocation blocks future API reads even if the indexer is behind. The escrow contract holds consultation payments and enforces the settlement rules.

## Local setup

Install Node.js 24 LTS with npm, and Docker with Compose v2 for PostgreSQL. From the repository root, run:

```sh
npm ci
```

Copy `.env.example` to `.env` with `Copy-Item .env.example .env` in PowerShell or `cp .env.example .env` in a POSIX shell. Start the local database:

```sh
docker compose up -d --wait postgres
```

Apply the API database migrations with `npm exec -w api -- prisma migrate deploy`. The wallet sign-in integration test uses the configured local database and runs with `npm run test:auth -w api`. The sign-in origin defaults to `http://127.0.0.1:3000` and can be set with `WEB_ORIGIN`.

With the API running in development, open [Swagger UI](http://127.0.0.1:3001/docs) or fetch the [OpenAPI JSON](http://127.0.0.1:3001/docs-json). In production (`NODE_ENV=production`), Swagger is disabled by default unless `ENABLE_SWAGGER=1` is set. Set `API_TRUST_PROXY=1` when deploying behind a reverse proxy (enabled automatically on Vercel).

Open the portal at [http://127.0.0.1:3000/](http://127.0.0.1:3000/) with the API, web app, and indexer running to try the synthetic wallet workflow, or visit [/test](http://127.0.0.1:3000/test) for the isolated offline clinic sandbox. The Next.js app proxies same-origin `/api/*` requests to `EHR_API_UPSTREAM` (defaulting to `http://127.0.0.1:3001` in local development) so HttpOnly session cookies stay on one origin. For a custom API origin, set `NEXT_PUBLIC_API_ORIGIN` or `EHR_API_UPSTREAM`.

To index finalized Base Sepolia contract events, configure `BASE_SEPOLIA_RPC_URL`, apply the migrations, and run `npm run build -w api` followed by `npm run indexer -w api`. Append `-- --once` to catch up and exit. PostgreSQL stores the checkpoints across restarts. Run `npm run test:indexer -w api` to check restart and duplicate handling.

The indexer defaults to 200 blocks per log request. If your RPC supports larger ranges, set `INDEXER_BLOCKS_PER_BATCH` to speed up historical catch-up. After 24 hours of indexed chain time, the worker hides unanchored uploads and retries outstanding unpins when Pinata is configured.

If Docker runs inside Ubuntu on WSL, run the Compose commands from the repository directory in Ubuntu. Prefix them with `sudo` if your Ubuntu account needs it to access Docker.

Start each app in its own terminal at the repository root.

| Command | Expected response |
| --- | --- |
| `npm run dev:api` | [API](http://127.0.0.1:3001/) returns `{"service":"ehr-api","status":"ok"}` |
| `npm run dev:web` | [Web app](http://127.0.0.1:3000/) displays the **EHR** portal landing page |

```sh
npm run lint
npm run build
docker compose exec -T postgres psql -U ehr -d ehr -c "SELECT 1"
```

The SQL check uses the default local database name and user from `.env.example`. The API uses PostgreSQL for sessions, records, and indexed events. Use `docker compose stop postgres` when finished to stop the database and keep its data.

## Hosted service credentials

For later phases, create a development project in [Neon](https://neon.com/), an API token in [Pinata](https://pinata.cloud/), and a Base Sepolia endpoint with your RPC provider. Store those values in your local `.env`. Create a separate throwaway wallet for deployments and fund it only with Base Sepolia test ETH. Supply `BASE_SEPOLIA_RPC_URL` and `DEPLOYER_PRIVATE_KEY` in the environment when using the Hardhat `baseSepolia` network.

## Known limits

The owner records API accepts encrypted uploads at `POST /records` with multipart fields `file`, `id` (the UUID used during encryption), `category`, `ciphertextHash`, `iv`, `wrappedKey`, `keyIv`, and `ephemeralPublicKey`. After upload, the owner submits `addRecord(owner, ciphertextHash)` to the registry. The list shows pending records and the download endpoint opens once the indexer sees a finalized matching event. Delete hides the record and removes wrapped keys before unpinning. Repeat the delete request if storage was temporarily unavailable.

Doctors with a live grant can provide the patient's address and a second wrapped key when uploading. They can list and download shared records with the `patient` query parameter. Patients can share via `POST /records/:id/keys/:recipient`, and retry key cleanup via `DELETE /records/keys/:recipient` after revoking on-chain. `GET /access-history` returns the signed-in owner's finalized grant changes and doctor download audit entries.

A wallet signature over the versioned encryption message derives the record-encryption identity. Treat that signature as a secret. A wallet that produces a different signature for the same message may lose access to existing wrapped keys.

Run `npm run test:crypto -w web`, `npm run test:vitals -w web`, and `npm run test:portal -w web` for client-side record encryption, vitals parsing, RBAC route access, clinical file validation, and log PHI redaction checks. Run `npm run test:storage -w api` and `npm run test:portal -w api` for ciphertext transport, security headers, and portal API telemetry tests. To exercise the real Pinata service, set `PINATA_JWT` and your HTTPS gateway origin in `PINATA_GATEWAY_URL` in the local environment file, then set `EHR_LIVE_PINATA=1` for the storage test. It pins one encrypted synthetic record, downloads and decrypts it, and unpins it.

For the finalized API round trip, run `npm run test:records:live` with the local PostgreSQL database, Base Sepolia RPC, and Pinata configured. Use a disposable `DEPLOYER_PRIVATE_KEY` registered as a patient with its encryption key already published. The command spends testnet gas to anchor one synthetic record, waits for finality, downloads and decrypts through the API, and removes the fixture. Its on-chain digest remains visible.

Recipients can retain files they already downloaded. Chain history is permanent. Encrypted copies on IPFS may outlive unpinning.


## Workspace structure and portal routes

The monorepo is organized into three npm workspaces:

- `contracts/` — Solidity contracts (`EHRRegistry`, `ConsultationEscrow`), Hardhat 3 tests, and Base Sepolia ABI/deployment manifest (`contracts/abi/base-sepolia.json`).
- `api/` — NestJS API and finalized event indexer organized into `api/src/common/` (shared chain config/SQL helpers, PostgreSQL pool, Pinata client), `api/src/indexer/` (block indexer, doctor status sync, stale record cleanup), and `api/src/modules/` (`auth`, `profile`, `records`, `appointments`, `vitals`, `admin`, `logs`, `health`), with root entrypoints (`app.ts`, `main.ts`, `indexer-runner.ts`).
- `web/` — Role-scoped Next.js 16 portal using `web/app/(auth)/` (public auth & onboarding), `web/app/(portal)/` (authenticated role-gated workspace), `web/app/api/[...path]/` (same-origin API proxy), and `web/proxy.ts` (optimistic session gating):

- **Public & auth**: `/` (landing), `/login` (SIWE wallet sign-in), `/register` (patient onboarding & doctor application), `/test` (offline sandbox demo with isolated in-memory state).
- **Patient portal**: `/dashboard` (KPIs, clinical vitals strip, My Doctors, prescriptions, recent activity), `/records` (client-side AES-256-GCM vault with author-safe anchor retry and inline preview), `/access` (on-chain grants, X25519 key sharing, revocation), `/vitals` (PostgreSQL clinical vitals log + encrypted Fitbit telemetry), `/doctors` (verified clinician directory), `/appointments` (escrow slot booking, settlement, and calendar), `/profile`, `/logs`.
- **Doctor workstation**: `/dashboard` (per-doctor appointment insights, monthly trends, availability schedule, top patients), `/doctor` (granted patient roster, clinical records, SOAP notes, e-prescriptions), `/doctor/analytics` (patient-wise charts & decrypted vitals, with `/patient` redirecting here), `/appointments` (interactive Appointment Calendar, escrow fee, and 30-minute slot management), `/profile`, `/logs`.
- **Admin governance**: `/admin` (live stats, per-doctor appointment insights, verification queue, doctor roster, escrow disputes, governance audit), `/roles` (platform role creation, account provisioning, permission revocation, and session termination with patient PHI redaction), `/appointments` (clinic-wide Appointment Calendar with doctor/status filtering and direct dispute resolution), `/status` (live backend dependency health and per-contract indexer checkpoints), `/profile`, `/logs` (system-wide audit log with server-side PHI redaction).

Additional backend endpoints added for portal integration and telemetry (tested via `npm run test:portal -w api`):

- `GET /records` — now includes `author` so pending anchor retries route only to the original uploader.
- `GET /vitals`, `POST /vitals`, `DELETE /vitals/:id` — PostgreSQL-backed patient clinical vital signs (`patient_vitals`) with auto-computed BMI, range validation, CSRF protection, and live on-chain grant enforcement for clinician access.
- `GET /doctor/patients/profiles` — doctor-only live-grant-filtered roster returning patient display names and shared record counts.
- `GET /doctor/insights` — doctor-only appointment analytics, 6-month total vs. completed trend, status breakdown, weekday availability, and top patients ranking.
- `GET /admin/stats` — admin-only live aggregates (user counts, undeleted record count, 14-day booking trend, escrow volume, per-doctor appointment breakdowns/slots/fees/volume).
- `GET/POST/PATCH/DELETE /admin/roles` & `GET/POST/PATCH /admin/accounts` (+ `POST /admin/accounts/:wallet/revoke-sessions`) — admin-only platform role and access control endpoints with self-lockout and last-admin protection, immediate session revocation, and redacted patient names.
- `GET /admin/appointments` — admin-only list of indexed appointments across active and legacy escrows.
- `GET /admin/system` — admin-only per-contract indexer checkpoints, finalized block height, per-contract lag, and probe latencies.
- `GET /logs` — authenticated role-scoped activity/audit telemetry feed with strict server-side PHI redaction for administrators.

## Appointments, samples, and status

From [My records](http://127.0.0.1:3000/records), approved doctors can publish 30-minute slots and set an escrow fee. Patients select a slot and pay from their wallet on Base Sepolia. The API verifies booking hashes against finalized escrow logs, and the appointment list follows finalized status changes. The active escrow rejects overlapping 30-minute slots for a doctor, including slots published under different IDs. The deployment manifest records both generations. The indexer follows both contracts, new bookings use the active escrow, and settlement uses the contract that emitted the original booking event. Doctors publish their fees and availability on the active escrow.

Patients can use **Load sample data** to encrypt and save one seven-day sample per wallet. Open **Analyze saved sample** after its anchor finalizes. The sample contains daily steps and sleep totals plus the first available heart-rate reading of each hour, extracted from the [CC0 Fitbit dataset](https://www.kaggle.com/datasets/arashnic/fitbit). Run the following command with the extracted April 12–May 12 directory to regenerate sample records.

```sh
python scripts/fitbit-samples.py /path/to/extracted/csvs /path/to/output
```

[Service status](http://127.0.0.1:3000/status) reports database, Base Sepolia RPC, Pinata API access, and indexer lag. The Pinata check uses file-list permission and reports API access. The live storage test checks the dedicated gateway.

An administrator needs an active `ADMIN` profile provisioned by the database operator to view the admin reports. The same wallet needs the deployed registry's admin role to approve or suspend doctors and resolve escrow disputes. The web app requests signatures from the connected wallet. Finalized approvals and suspensions update doctor profiles on the next indexer pass.

## API container

Build the image from the repository root.

```sh
docker build -t ehr-api:local .
```

Apply Prisma migrations before starting the API. Provide the database URL and other runtime settings as environment variables. In production, set an HTTPS `WEB_ORIGIN` and terminate HTTPS at your hosting platform or proxy. Publish port 3001 for the API and run the indexer from the same image with `node api/dist/indexer-runner.js` as its command. The indexer and API use the same database. The GitHub Actions workflow runs migrations and tests against an isolated PostgreSQL service.


## Single-origin deployment

`compose.production.yaml` runs the API, indexer, web app and Caddy. Caddy terminates HTTPS and forwards `/api/*` to the API, so browser requests and session cookies use the same HTTPS origin. The API and web containers are reachable through Caddy on the Compose network.

Set a DNS record for the host and point `WEB_ORIGIN` at its public HTTPS origin without a path. Set `DATABASE_URL` to the hosted PostgreSQL connection string and supply the Base Sepolia and Pinata settings through your deployment environment or a private environment file. Apply the Prisma migrations to that database first. Keep TCP ports 80 and 443 reachable for Caddy.

```sh
docker compose --env-file /path/to/private.env -f compose.production.yaml build api web
docker compose --env-file /path/to/private.env -f compose.production.yaml up -d --no-build
```

Open the site's `/status` page to check dependencies and indexer lag. A standalone web build can still use a separate API origin through `NEXT_PUBLIC_API_ORIGIN`.

## Local walkthrough

1. Open the records page with a disposable Base Sepolia patient wallet. Create a profile and upload the sample vitals. Approve the wallet prompts to publish the encryption key and anchor the ciphertext digest.
2. Use a second disposable wallet with an approved doctor profile. Publish its encryption key and a future slot.
3. Return to the patient wallet and refresh after finality. Grant time-limited access and share the confirmed record. Open it as the doctor, then check the patient's access history.
4. Revoke the grant as the patient. The doctor's next read is refused. For escrow, book an available slot, confirm the payment in the wallet, and refresh bookings after finality.

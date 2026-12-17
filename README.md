# Blockchain EHR

Patient-controlled electronic health records, clinical vitals tracking, and escrow-backed teleconsultations on **Base Sepolia** — combining client-side zero-knowledge encryption (`AES-256-GCM` + `X25519`), IPFS ciphertext storage, PostgreSQL indexing, and Solidity smart contracts.

![Node.js](https://img.shields.io/badge/Node.js-24_LTS-339933?logo=nodedotjs&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16.5.1-000000?logo=nextdotjs&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-12.6.3-E0234E?logo=nestjs&logoColor=white)
![Solidity](https://img.shields.io/badge/Solidity-0.8.28-363636?logo=solidity&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Prisma_7.10-4169E1?logo=postgresql&logoColor=white)
![Network](https://img.shields.io/badge/Base_Sepolia-Chain_84532-0052FF)

> **Synthetic data only.** This project is a testnet prototype and portfolio/capstone build — never upload real Protected Health Information (PHI).

---

## TL;DR

- **What it does:** Patients encrypt clinical documents locally in the browser, pin ciphertext to IPFS (Pinata), and anchor content digests on Base Sepolia (`EHRRegistry`). Clinicians can only decrypt records when they hold **both** an active on-chain grant and a recipient-wrapped `X25519` key. Consultations are booked and settled through an on-chain escrow (`ConsultationEscrow`).
- **Role-scoped portal:** Dedicated experiences for **Patients** (vault, vitals, grants, appointments), **Doctors** (granted charts, SOAP notes, e-Rx, schedule calendar, appointment insights), and **Admins** (clinician verification, dispute resolution, platform RBAC & session revocation, system health — with strict server-side PHI redaction).
- **Try without a wallet or backend:** Visit `/test` for a self-contained in-browser Demo Sandbox with instant role switching (Patient / Doctor / Admin) and dynamic dates.

---

## Architecture

### System Overview

```mermaid
flowchart LR
  subgraph client["Client Browser"]
    UI["Next.js React UI"]
    Crypto["WebCrypto AES-256-GCM + X25519"]
    Wallet["Injected Wallet (MetaMask / SIWE)"]
  end

  subgraph edge["Web Edge (Next.js 16)"]
    Proxy["Same-Origin API Proxy (/api/*)"]
    Guard["Route Proxy Guard (web/proxy.ts)"]
  end

  subgraph backend["Backend Runtime (NestJS 12)"]
    API["REST API (Auth, Records, Vitals, Admin, Logs)"]
    Indexer["Finalized Block Event Indexer"]
  end

  subgraph storage["Off-Chain Storage"]
    PG[("PostgreSQL (Neon / Docker)")]
    IPFS["Pinata IPFS (Encrypted Blobs)"]
  end

  subgraph chain["Base Sepolia L2 (Chain 84532)"]
    Reg["EHRRegistry.sol"]
    Escrow["ConsultationEscrow.sol"]
  end

  UI --> Crypto
  UI -->|"HttpOnly cookie + CSRF origin check"| Proxy
  Guard -.->|"Role & session gate"| UI
  Proxy -->|"Server-to-server forward"| API
  Wallet -->|"Signed txs: anchor, grant, escrow"| Reg
  Wallet -->|"Book, complete, cancel, dispute"| Escrow
  API -->|"Live grant verification (instant revocation)"| Reg
  API -->|"Sessions, profiles, vitals, wrapped keys, RBAC"| PG
  API -->|"Pin / fetch / unpin ciphertext"| IPFS
  Reg -->|"Finalized logs"| Indexer
  Escrow -->|"Finalized logs"| Indexer
  Indexer -->|"Indexed events & durable checkpoints"| PG
```

### Zero-Knowledge Record Encryption & Access Flow

```mermaid
sequenceDiagram
  autonumber
  actor Patient as Patient Browser
  participant API as NestJS API
  participant IPFS as Pinata IPFS
  participant Chain as EHRRegistry (Base Sepolia)
  actor Doctor as Doctor Browser

  Patient->>Patient: Generate random AES-256-GCM key & encrypt file
  Patient->>Patient: Wrap AES key for self via X25519 (wallet-derived identity)
  Patient->>API: POST /records (ciphertext + SHA-256 digest + wrappedKey)
  API->>IPFS: Pin encrypted ciphertext blob
  Patient->>Chain: addRecord(patient, ciphertextHash)
  Patient->>Chain: grantAccess(doctor, expiresAt)
  Patient->>Patient: Re-wrap AES key with Doctor's on-chain X25519 public key
  Patient->>API: POST /records/:id/keys/:doctor (wrappedKey)

  Doctor->>API: GET /records/:id?patient=0x...
  API->>Chain: Live check: hasActiveGrant(patient, doctor)
  API->>IPFS: Fetch ciphertext (only if grant is live)
  API-->>Doctor: Ciphertext + doctor's wrappedKey + on-chain digest
  Doctor->>Doctor: Verify digest, unwrap AES key, decrypt locally in memory
```

### Key Architectural Decisions

- **Same-origin API proxy (`web/app/api/[...path]/route.ts`):** All browser API calls stay on the web origin, keeping `HttpOnly; SameSite=Lax` SIWE session cookies first-party with strict `Origin` / `Sec-Fetch-Site` CSRF validation and a 12 MiB upload cap.
- **Live on-chain grant checks:** Every clinician record read and vitals read checks the active grant state directly against Base Sepolia so revocations take effect immediately — even if the finalized event indexer is still catching up.
- **Zero plaintext PHI on the server or in admin views:** Records are encrypted/decrypted exclusively in browser memory. Admin governance routes (`/admin/*`, `/roles`, `/logs`) redact patient identities and exclude clinical payloads by design.
- **Dual-generation escrow indexing:** The indexer tracks both the active `ConsultationEscrow` (which enforces non-overlapping 30-minute doctor slot buckets) and the legacy escrow contract so historical appointments remain settleable.

---

## Core Features by Role

| Role | Routes | Highlights |
| --- | --- | --- |
| **Public / Sandbox** | `/`, `/login`, `/register`, `/test` | SIWE wallet sign-in, patient/doctor onboarding, offline multi-role Demo Sandbox with dynamically dated charts & calendar |
| **Patient** | `/dashboard`, `/records`, `/access`, `/vitals`, `/doctors`, `/appointments`, `/profile`, `/logs` | Client-side encrypted vault with inline preview & retry anchoring, X25519 sharing & instant revocation, PostgreSQL clinical vitals + Fitbit telemetry, verified doctor directory, escrow booking & calendar |
| **Doctor** | `/dashboard`, `/doctor`, `/doctor/analytics`, `/appointments`, `/profile`, `/logs` | Grouped 6-month appointment insights, granted patient charts, structured SOAP notes & e-prescriptions, decrypted patient vitals analytics, interactive Month/Week/Day/Agenda calendar, 30-min slot & fee publishing |
| **Admin** | `/admin`, `/roles`, `/appointments`, `/status`, `/profile`, `/logs` | Per-doctor metrics, clinician verification & suspension queue, escrow dispute arbitration, custom platform roles & permission revocation with instant session invalidation, per-contract indexer health & redacted audit logs |

---

## Tech Stack & Requirements

### Prerequisites

- **Node.js** `24 LTS` (`.nvmrc` pinned to `24`) and **npm** `10+`
- **PostgreSQL 16+** — local via Docker Compose v2, or hosted on [Neon](https://neon.com/)
- **Optional (Live Chain & Storage Mode):** MetaMask on Base Sepolia (`84532`), Base Sepolia RPC endpoint (Alchemy/Infura/QuickNode), and [Pinata](https://pinata.cloud/) API JWT + dedicated gateway

### Libraries & Versions

| Workspace | Category | Packages & Versions |
| --- | --- | --- |
| **`web/`** | Framework & UI | `next` `16.5.1`, `react` / `react-dom` `19.2.8`, `tailwindcss` `^4`, `@radix-ui/react-dialog` `^1.3.4`, `@radix-ui/react-tooltip` `^1.4.4`, `lucide-react` `^1.28.0`, `cmdk` `^1.1.1`, `sonner` `^2.0.7`, `next-themes` `^0.4.6` |
| **`web/`** | Charts, State & Motion | `recharts` `^3.10.1`, `@reduxjs/toolkit` `^2.12.0`, `react-redux` `^9.3.0`, `framer-motion` `^15.0.3`, `lenis` `^1.3.31` |
| **`web/`** | Web3 & Client Crypto | `viem` `^2.58.13`, `@noble/curves` `^2.5.0` (X25519 key agreement) + native WebCrypto (`AES-256-GCM`, `SHA-256`) |
| **`api/`** | Server & Security | `@nestjs/core` / `@nestjs/common` / `@nestjs/platform-express` `12.6.3`, `@nestjs/throttler` `^6.8.0`, `@nestjs/swagger` `^12.1.3`, `rxjs` `^7.8.0` |
| **`api/`** | Database & Chain | `pg` `^8.23.1`, `prisma` `^7.10.1` (CLI & SQL migrations), `viem` `^2.58.13` |
| **`contracts/`** | Smart Contracts | `solidity` `0.8.28`, `hardhat` `3.25.0`, `@openzeppelin/contracts` `^5.6.1`, `@nomicfoundation/hardhat-ignition` `^3.1.11`, `@nomicfoundation/hardhat-verify` `^3.1.6` |
| **Root** | Tooling & Validation | `typescript` `~5.9.3`, `eslint` `^9.39.0`, `eslint-config-next` `16.5.1`, `zod` `^4.6.7`, `@neon/config` `^1.14.20` |

---

## Project Structure

```text
EHR/
├── contracts/                      # Solidity workspace (Hardhat 3)
│   ├── contracts/
│   │   ├── EHRRegistry.sol         # Profiles, X25519 public keys, record anchors, timed grants
│   │   └── ConsultationEscrow.sol  # Doctor fees, non-overlapping 30-min slots, escrow settlement
│   ├── abi/base-sepolia.json       # Deployed addresses, start blocks, legacy escrow manifest
│   └── test/                       # 28 Solidity tests (EHRRegistry.t.sol, ConsultationEscrow.t.sol)
├── api/                            # NestJS 12 REST API + finalized chain event indexer
│   ├── prisma/
│   │   ├── schema.prisma           # PostgreSQL schema
│   │   └── migrations/             # 9 SQL migrations (users, auth, indexer, records, vitals, roles)
│   ├── src/
│   │   ├── common/                 # PostgreSQL pool, Base Sepolia client, Pinata transport
│   │   ├── indexer/                # Block indexer, doctor status sync, stale upload cleanup
│   │   ├── modules/                # auth, profile, records, appointments, vitals, admin, logs, health
│   │   ├── app.ts                  # NestJS app factory, Helmet-style headers, CORS, Swagger
│   │   ├── main.ts                 # HTTP API entrypoint (API_HOST / API_PORT)
│   │   └── indexer-runner.ts       # Standalone background event-indexing worker
│   └── test/                       # Storage, auth, indexer, and portal/security test suites
├── web/                            # Next.js 16 App Router portal
│   ├── app/
│   │   ├── (auth)/                 # /login, /register, /test (offline sandbox)
│   │   ├── (portal)/               # Role-gated workspace (dashboard, records, vitals, appointments,
│   │   │                           # access, doctors, doctor, admin, roles, logs, status, profile)
│   │   └── api/[...path]/route.ts  # Same-origin API proxy with CSRF & payload enforcement
│   ├── components/                 # ehr/ (calendar, vitals, dashboards), layout/, providers/, ui/
│   ├── lib/ehr/                    # Crypto, SIWE wallet clients, demo sandbox store, RBAC helpers
│   ├── proxy.ts                    # Server-side optimistic session & role route guard
│   └── test/                       # Crypto, sample vitals, RBAC/file-validation/redaction tests
├── deploy/Caddyfile                # Reverse proxy & automatic HTTPS config for VPS deployments
├── scripts/                        # stage-vercel-api.mjs, fitbit-samples.py, live smoke tests
├── .github/workflows/ci.yml        # Automated lint, build, migrations, and test pipeline
├── Dockerfile                      # Production multi-stage image for NestJS API & indexer
├── Dockerfile.web                  # Production image for Next.js frontend
├── compose.yaml                    # Local PostgreSQL service
└── compose.production.yaml         # All-in-one VPS stack (Caddy + Web + API + Indexer)
```

---

## Deployed Contracts (Base Sepolia · Chain `84532`)

| Contract | Address | Start Block | Purpose |
| --- | --- | --- | --- |
| `EHRRegistry` | `0x4b18fdE7da5d453A9BFDa8B085C9b46dD486D410` | `71273116` | Patient/doctor lifecycle, X25519 keys, record hashes, time-bound grants |
| `ConsultationEscrow` *(Active)* | `0xb01E5b179fEeA053bc1eeDe277563986286358DD` | `71521552` | Doctor fee config, 30-min bucket overlap prevention, booking & dispute escrow |
| `ConsultationEscrow` *(Legacy)* | `0xb47893CCD8f9ea828CBC3C64bBF0e0D7116CBBF1` | `71273144` | Indexed alongside active escrow for settling historical bookings |

---

## API Surface Overview

When running locally in development, interactive OpenAPI docs are available at `http://127.0.0.1:3001/docs` (automatically disabled in `NODE_ENV=production` unless `ENABLE_SWAGGER=1`).

| Prefix | Key Endpoints | Access |
| --- | --- | --- |
| `/auth` | `GET /auth/nonce`, `POST /auth/verify`, `POST /auth/logout` | Public (SIWE + HttpOnly cookie) |
| `/me` & `/doctors` | `GET/PATCH /me`, `GET /doctors` | Authenticated |
| `/records` & `/access-history` | `POST/GET /records`, `GET/DELETE /records/:id`, `POST /records/:id/keys/:recipient`, `DELETE /records/keys/:recipient`, `GET /access-history` | Patient / Granted Doctor |
| `/vitals` | `GET /vitals`, `POST /vitals`, `DELETE /vitals/:id` | Patient / Granted Doctor |
| `/appointments` | `GET /appointments`, `GET /appointments/slots`, `POST /appointments/sync` | Patient / Doctor |
| `/doctor` | `GET /doctor/patients/profiles`, `GET /doctor/insights` | Active Doctor |
| `/admin` | `GET /admin/stats`, `GET /admin/doctors`, `GET /admin/users`, `GET /admin/audit`, `GET /admin/appointments`, `GET /admin/appointments/disputes`, `GET /admin/system`, `GET/POST/PATCH/DELETE /admin/roles`, `GET/POST/PATCH /admin/accounts`, `POST /admin/accounts/:wallet/revoke-sessions` | Active Admin (PHI redacted) |
| `/logs` & `/health` | `GET /logs` (role-scoped), `GET /health` (DB, RPC, Pinata, indexer lag) | Authenticated / Public health |

---

## Running Locally

### 1. Install dependencies & configure environment

```bash
npm ci
cp .env.example .env          # PowerShell: Copy-Item .env.example .env
```

Fill in `.env` (for full live mode, add `BASE_SEPOLIA_RPC_URL`, `PINATA_JWT`, and `PINATA_GATEWAY_URL`; for offline sandbox testing only, you can skip directly to `npm run dev:web` and open `/test`).

> **Origin tip:** Set `WEB_ORIGIN` in `.env` to match the exact URL you open in your browser (`http://localhost:3000` or `http://127.0.0.1:3000`) so SIWE domain verification and session cookies match cleanly.

### 2. Start PostgreSQL & apply migrations

**Option A — Local Docker PostgreSQL:**
```bash
docker compose up -d --wait postgres
npm exec -w api -- prisma migrate deploy
```

**Option B — Hosted Neon PostgreSQL:**
```bash
# Set DATABASE_URL in .env to your Neon connection string, then:
npm exec -w api -- prisma migrate deploy
```

### 3. Start the services (in separate terminals)

```bash
# Terminal 1 — NestJS API (http://127.0.0.1:3001)
npm run dev:api

# Terminal 2 — Next.js Portal (http://127.0.0.1:3000 or http://localhost:3000)
npm run dev:web

# Terminal 3 (optional, for live on-chain sync) — Finalized Block Indexer
npm run build -w api && npm run indexer -w api
```

*(Append `-- --once` to `npm run indexer -w api` to catch up and exit; set `INDEXER_BLOCKS_PER_BATCH` if your RPC supports larger `eth_getLogs` ranges.)*

### 4. Verify & run tests

```bash
# Static quality & production build across all 3 workspaces
npm run lint
npm run typecheck -w web
npm run build

# Unit, security, and contract tests (no database required)
npm test -w contracts              # 28 Solidity tests (EHRRegistry + ConsultationEscrow)
npm run test:crypto -w web         # AES-256-GCM + X25519 wrapping round trips
npm run test:vitals -w web         # Fitbit telemetry parser & missing-day gap handling
npm run test:portal -w web         # Route RBAC, file signature validation, admin PHI redaction
npm run test:storage -w api        # Pinata transport & retry logic (add EHR_LIVE_PINATA=1 for live)
npm run test:portal -w api         # Telemetry routes, headers, Swagger prod gating

# Database-backed integration tests (requires running PostgreSQL)
npm run test:auth -w api           # SIWE wallet challenge & session rotation
npm run test:indexer -w api        # Checkpoint persistence & duplicate log handling
```

---

## Cloud Deployment Guide

### Hosting Options & Recommendations

| Strategy | Best For | Stack | Indexer Support |
| --- | --- | --- | --- |
| **Recommended Cloud Stack** | Full live production demo on free/low-cost tiers | **Vercel** (`web/`) + **Render / Railway / Fly.io** (`api` + `indexer` via `Dockerfile`) + **Neon** (PostgreSQL) + **Pinata** (IPFS) | Always-on worker (`node api/dist/indexer-runner.js`) |
| **Quick Staging Stack** | Fast showcase & sandbox/REST demo | **Vercel** (`web/`) + **Vercel Serverless** (`api` via `scripts/stage-vercel-api.mjs`) + **Neon** + **Pinata** | Run indexer on-demand or separate worker |
| **Single-VPS All-in-One** | Full self-hosted control | **Docker Compose** (`compose.production.yaml` + Caddy automatic HTTPS) + **Neon** or local Postgres | Built-in container service |

### Recommended Cloud Deployment Steps (Vercel + Render/Railway + Neon)

1. **Database (Neon):** Create a PostgreSQL database and apply migrations once against the direct/unpooled URL:
   ```bash
   DATABASE_URL="postgresql://..." npm exec -w api -- prisma migrate deploy
   ```
2. **Backend API + Indexer (Render / Railway / Fly.io):**
   - Deploy a **Web Service** from the repository root using `Dockerfile` (starts `node api/dist/main.js`).
   - Deploy a **Background Worker** from the same image with command `node api/dist/indexer-runner.js`.
   - Note that `api/src/main.ts` listens on `API_HOST` (`0.0.0.0`) and `API_PORT` (`3001` by default) — align `API_PORT` with your host's expected port and set `API_TRUST_PROXY=1`.
3. **Frontend (Vercel):**
   - Import the repository in Vercel with **Root Directory** set to `web` and Node.js `24.x`.
   - Set `EHR_API_UPSTREAM=https://<your-api-domain>` and `NEXT_PUBLIC_SITE_URL=https://<your-web-domain>`.
   - Once deployed, set `WEB_ORIGIN=https://<your-web-domain>` (no trailing slash) on the backend API and redeploy the API.
4. **Post-Deploy Verification:**
   - Check `https://<your-web-domain>/api/health` to confirm `api`, `database`, `rpc`, `pinata`, and `indexer` are healthy.
   - Smoke test `/test` (Demo Sandbox) and `/login` (MetaMask Base Sepolia sign-in).

#### Optional: Staging the API on Vercel Serverless

```bash
npm run build -w api
node scripts/stage-vercel-api.mjs
cd .vercel-api && vercel --prod
```

#### Optional: Single-VPS Deployment with Caddy HTTPS

Point DNS A/AAAA records to your server (ports `80` and `443` open), apply Prisma migrations, and launch:

```bash
docker compose --env-file /path/to/private.env -f compose.production.yaml build api web
docker compose --env-file /path/to/private.env -f compose.production.yaml up -d --no-build
```

### Environment Variables Reference

| Variable | Where Needed | Description |
| --- | --- | --- |
| `DATABASE_URL` | API, Indexer, Migrations | PostgreSQL connection string (Neon pooler URL at runtime; unpooled for migrations) |
| `WEB_ORIGIN` | API | Exact public HTTPS origin of the frontend (e.g. `https://ehr.example.com`, no trailing slash) |
| `BASE_SEPOLIA_RPC_URL` | API, Indexer, Contracts | Base Sepolia JSON-RPC endpoint |
| `PINATA_JWT` | API, Indexer | Pinata API token for pinning/unpinning encrypted blobs |
| `PINATA_GATEWAY_URL` | API | Dedicated HTTPS Pinata gateway URL |
| `API_HOST` / `API_PORT` | API | Bind address (`0.0.0.0` in containers) and port (`3001` default) |
| `API_TRUST_PROXY` | API | Set to `1` behind reverse proxies (auto-enabled on Vercel) |
| `ENABLE_SWAGGER` | API | Optional (`1` to expose `/docs` in production; off by default) |
| `EHR_API_UPSTREAM` | Web (Vercel/Node) | HTTPS origin of the deployed NestJS API proxied by `/api/[...path]` |
| `NEXT_PUBLIC_SITE_URL` | Web | Public canonical site URL for metadata/OpenGraph |
| `DEPLOYER_PRIVATE_KEY` | Contracts *(CLI only)* | Disposable testnet wallet private key for Hardhat deployments (never set on web/API) |

---

## Security & Known Limits

- **Deterministic encryption identity:** A wallet signature over a versioned domain message derives the user's `X25519` keypair. Treat that signature as a secret; switching to a wallet implementation with non-deterministic ECDSA signatures (`RFC 6979` non-compliant) can prevent unwrapping older keys.
- **Immutability & retention:** Revoking an on-chain grant immediately blocks future API reads, but recipients can retain files they previously decrypted, on-chain ciphertext hashes are permanent, and IPFS copies may persist beyond unpinning.
- **Admin bootstrap:** Admin governance routes require an active `ADMIN` account in PostgreSQL; on-chain doctor approvals and dispute resolutions also require the `EHRRegistry` contract admin wallet.
- **Fitbit sample generator:** The bundled 7-day telemetry fixture comes from the [CC0 Fitbit dataset](https://www.kaggle.com/datasets/arashnic/fitbit) and can be regenerated via `python scripts/fitbit-samples.py /path/to/csvs /path/to/output`.

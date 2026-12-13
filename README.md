# Blockchain EHR

A Base Sepolia demo for patient-controlled access to encrypted health records. The initial workspace contains a NestJS API, a Next.js web app, and Hardhat 3 configuration. Use synthetic data only.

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

With the API running, open [Swagger UI](http://127.0.0.1:3001/docs) or fetch the [OpenAPI JSON](http://127.0.0.1:3001/docs-json).

Open [My records](http://127.0.0.1:3000/records) with the API, web app, and indexer running to try the synthetic owner workflow. Use the same hostname for the web app and API so the session cookie is available. For a custom API origin, set `NEXT_PUBLIC_API_ORIGIN` for the web app.

To index finalized Base Sepolia contract events, configure `BASE_SEPOLIA_RPC_URL`, apply the migrations, and run `npm run build -w api` followed by `npm run indexer -w api`. Append `-- --once` to catch up and exit. PostgreSQL stores the checkpoints across restarts. Run `npm run test:indexer -w api` to check restart and duplicate handling.

The indexer defaults to 200 blocks per log request. If your RPC supports larger ranges, set `INDEXER_BLOCKS_PER_BATCH` to speed up historical catch-up. After 24 hours of indexed chain time, the worker hides unanchored uploads and retries outstanding unpins when Pinata is configured.

If Docker runs inside Ubuntu on WSL, run the Compose commands from the repository directory in Ubuntu. Prefix them with `sudo` if your Ubuntu account needs it to access Docker.

Start each app in its own terminal at the repository root.

| Command | Expected response |
| --- | --- |
| `npm run dev:api` | [API](http://127.0.0.1:3001/) returns `{"service":"ehr-api","status":"ok"}` |
| `npm run dev:web` | [Web app](http://127.0.0.1:3000/) displays **Blockchain EHR** |

```sh
npm run lint
npm run build
docker compose exec -T postgres psql -U ehr -d ehr -c "SELECT 1"
```

The SQL check uses the default local database name and user from `.env.example`. The API and web starter apps can run without PostgreSQL. Use `docker compose stop postgres` when finished to stop the database and keep its data.

## Hosted service credentials

For later phases, create a development project in [Neon](https://neon.com/), an API token in [Pinata](https://pinata.cloud/), and a Base Sepolia endpoint with your RPC provider. Store those values in your local `.env`. Create a separate throwaway wallet for deployments and fund it only with Base Sepolia test ETH. Supply `BASE_SEPOLIA_RPC_URL` and `DEPLOYER_PRIVATE_KEY` in the environment when using the Hardhat `baseSepolia` network.

## Known limits

The owner records API accepts encrypted uploads at `POST /records` with multipart fields `file`, `id` (the UUID used during encryption), `category`, `ciphertextHash`, `iv`, `wrappedKey`, `keyIv`, and `ephemeralPublicKey`. After upload, the owner submits `addRecord(owner, ciphertextHash)` to the registry. The list shows pending records and the download endpoint opens once the indexer sees a finalized matching event. Delete hides the record and removes wrapped keys before unpinning. Repeat the delete request if storage was temporarily unavailable.

Doctors with a live grant can provide the patient's address and a second wrapped key when uploading. They can list and download shared records with the `patient` query parameter. Patients can share via `POST /records/:id/keys/:recipient`, and retry key cleanup via `DELETE /records/keys/:recipient` after revoking on-chain. `GET /access-history` returns the signed-in owner's finalized grant changes and doctor download audit entries.

A wallet signature over the versioned encryption message derives the record-encryption identity. Treat that signature as a secret. A wallet that produces a different signature for the same message may lose access to existing wrapped keys.

Run `npm run test:crypto -w web` for the synthetic record round trip and tamper checks. Run `npm run test:storage -w api` for the ciphertext transport test. To exercise the real Pinata service, set `PINATA_JWT` and your HTTPS gateway origin in `PINATA_GATEWAY_URL` in the local environment file, then set `EHR_LIVE_PINATA=1` for the storage test. It pins one encrypted synthetic record, downloads and decrypts it, and unpins it.

Recipients can retain files they already downloaded. Chain history is permanent. Encrypted copies on IPFS may outlive unpinning.

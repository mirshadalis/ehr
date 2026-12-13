CREATE TABLE "chain_events" (
    "chain_id" INTEGER NOT NULL,
    "contract" VARCHAR(42) NOT NULL,
    "block_number" BIGINT NOT NULL,
    "block_hash" VARCHAR(66) NOT NULL,
    "tx_hash" VARCHAR(66) NOT NULL,
    "log_index" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    PRIMARY KEY ("chain_id", "tx_hash", "log_index")
);

CREATE INDEX "chain_events_contract_order_idx"
    ON "chain_events" ("chain_id", "contract", "block_number", "log_index");

CREATE TABLE "indexer_state" (
    "chain_id" INTEGER NOT NULL,
    "contract" VARCHAR(42) NOT NULL,
    "last_block" BIGINT NOT NULL,
    "last_block_hash" VARCHAR(66),
    PRIMARY KEY ("chain_id", "contract")
);

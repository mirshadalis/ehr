CREATE TABLE "records" (
    "id" UUID PRIMARY KEY,
    "owner_wallet" VARCHAR(42) NOT NULL,
    "category" VARCHAR(64) NOT NULL,
    "ciphertext_hash" VARCHAR(66) NOT NULL,
    "iv" VARCHAR(26) NOT NULL,
    "pin_id" UUID,
    "cid" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    UNIQUE ("owner_wallet", "ciphertext_hash")
);

CREATE TABLE "record_keys" (
    "record_id" UUID NOT NULL REFERENCES "records"("id") ON DELETE CASCADE,
    "recipient" VARCHAR(42) NOT NULL,
    "wrapped_key" VARCHAR(98) NOT NULL,
    "ephemeral_public_key" VARCHAR(66) NOT NULL,
    "iv" VARCHAR(26) NOT NULL,
    PRIMARY KEY ("record_id", "recipient")
);

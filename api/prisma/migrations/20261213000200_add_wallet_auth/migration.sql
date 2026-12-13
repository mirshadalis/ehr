CREATE TABLE "auth_challenges" (
    "digest" TEXT PRIMARY KEY,
    "wallet" VARCHAR(42) NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL
);

CREATE INDEX "auth_challenges_expires_at_idx" ON "auth_challenges"("expires_at");

CREATE TABLE "auth_sessions" (
    "digest" TEXT PRIMARY KEY,
    "wallet" VARCHAR(42) NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL
);

CREATE INDEX "auth_sessions_expires_at_idx" ON "auth_sessions"("expires_at");

CREATE TYPE "UserRole" AS ENUM ('PATIENT', 'DOCTOR', 'ADMIN');
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'PENDING', 'SUSPENDED');

CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "wallet" VARCHAR(42) NOT NULL,
    "role" "UserRole" NOT NULL,
    "name" TEXT,
    "public_key" TEXT,
    "status" "UserStatus" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "users_wallet_format" CHECK ("wallet" ~ '^0x[0-9a-f]{40}$')
);

CREATE UNIQUE INDEX "users_wallet_key" ON "users"("wallet");

ALTER TABLE "records" ADD COLUMN "author_wallet" VARCHAR(42);
UPDATE "records" SET "author_wallet" = "owner_wallet";
ALTER TABLE "records" ALTER COLUMN "author_wallet" SET NOT NULL;

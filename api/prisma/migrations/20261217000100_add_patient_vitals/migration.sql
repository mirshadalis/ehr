CREATE TABLE "patient_vitals" (
    "id" UUID NOT NULL,
    "patient_wallet" VARCHAR(42) NOT NULL,
    "author_wallet" VARCHAR(42) NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "systolic" INTEGER,
    "diastolic" INTEGER,
    "heart_rate" INTEGER,
    "spo2" INTEGER,
    "temperature_c" DOUBLE PRECISION,
    "weight_kg" DOUBLE PRECISION,
    "height_cm" DOUBLE PRECISION,
    "glucose_mg_dl" INTEGER,
    "notes" VARCHAR(280),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "patient_vitals_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "patient_vitals_owner_order_idx" ON "patient_vitals" ("patient_wallet", "recorded_at" DESC);

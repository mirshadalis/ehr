CREATE TABLE "platform_roles" (
    "slug" VARCHAR(64) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "base_role" "UserRole" NOT NULL,
    "description" VARCHAR(240),
    "permissions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "platform_roles_pkey" PRIMARY KEY ("slug")
);

ALTER TABLE "users"
    ADD COLUMN "role_slug" VARCHAR(64),
    ADD COLUMN "revoked_permissions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

INSERT INTO "platform_roles" ("slug", "name", "base_role", "description", "permissions", "is_system")
VALUES
    (
      'patient',
      'Patient',
      'PATIENT',
      'Default patient portal role for personal records, vitals, and consultations.',
      ARRAY['portal:access', 'appointments:book', 'records:upload', 'records:share', 'vitals:track'],
      true
    ),
    (
      'doctor',
      'Clinician (Doctor)',
      'DOCTOR',
      'Verified clinician role for granted charts, slot publishing, and escrow consultations.',
      ARRAY['portal:access', 'appointments:manage_slots', 'records:upload', 'vitals:track'],
      true
    ),
    (
      'admin',
      'Registry Administrator',
      'ADMIN',
      'Platform governance role for clinician verification, disputes, and access administration (no PHI access).',
      ARRAY['portal:access', 'admin:verify_doctors', 'admin:resolve_disputes', 'admin:manage_roles'],
      true
    )
ON CONFLICT ("slug") DO NOTHING;

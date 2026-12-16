-- Per-store settings by key (first use: the Profit & Loss PIN).
-- Run in: Supabase Dashboard → SQL Editor → New query. Safe to run more than once.

CREATE TABLE IF NOT EXISTS "OrganizationSetting" (
    "id"             TEXT NOT NULL,
    "key"            TEXT NOT NULL,
    "value"          JSONB NOT NULL,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3) NOT NULL,
    "organizationId" TEXT NOT NULL,

    CONSTRAINT "OrganizationSetting_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OrganizationSetting_organizationId_fkey"
        FOREIGN KEY ("organizationId")
        REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "OrganizationSetting_organizationId_key_key"
    ON "OrganizationSetting"("organizationId", "key");

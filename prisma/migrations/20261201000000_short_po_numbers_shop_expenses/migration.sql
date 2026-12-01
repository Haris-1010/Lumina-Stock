-- Short PO numbers and shop expense categories.
-- Run in: Supabase Dashboard → SQL Editor → New query (before deploying the app change).

-- 1. Shop expense categories for the new Expense page.
--    ADD VALUE cannot run inside a transaction block, so these come first, on their own.
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'RENT';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'UTILITIES';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'SALARY';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'MAINTENANCE';

BEGIN;

-- 2. Renumber every existing PO to a running count per store, oldest first:
--    PO-20261115-001 → 001, PO-20261115-002 → 002 … (deleted POs keep a number too,
--    so numbers are never reused). Numbers past 999 simply grow: 1000, 1001 …
WITH numbered AS (
  SELECT id,
         ROW_NUMBER() OVER (PARTITION BY "organizationId" ORDER BY "createdAt", id) AS n
  FROM "PurchaseOrder"
)
UPDATE "PurchaseOrder" AS po
SET "poNumber" = CASE WHEN numbered.n < 1000 THEN LPAD(numbered.n::text, 3, '0') ELSE numbered.n::text END
FROM numbered
WHERE po.id = numbered.id;

-- 3. One number per store.
CREATE UNIQUE INDEX IF NOT EXISTS "PurchaseOrder_organizationId_poNumber_key"
  ON "PurchaseOrder"("organizationId", "poNumber");

COMMIT;

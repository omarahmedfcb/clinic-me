-- 2c (ruled 2026-11-09): the record of the one-time correction of timestamps Prisma wrote under a non-UTC session. The
-- operations script creates the same table, with the same statements, before this migration exists on a server.
CREATE TABLE IF NOT EXISTS "timestamp_corrections" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "run_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "table_name" TEXT,
    "column_name" TEXT,
    "rows_shifted" INTEGER,
    "offset_seconds" INTEGER NOT NULL,
    "ran_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ran_by" TEXT NOT NULL DEFAULT current_user,
    CONSTRAINT "timestamp_corrections_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "timestamp_corrections_kind" CHECK ("kind" IN ('RUN', 'SHIFTED', 'RECEIPTS_LEFT'))
);
-- One RUN row ever: a second correction fails here, whatever the script believes.
CREATE UNIQUE INDEX IF NOT EXISTS "timestamp_corrections_one_run" ON "timestamp_corrections" ((true)) WHERE "kind" = 'RUN';

ALTER TABLE "timestamp_corrections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "timestamp_corrections" FORCE ROW LEVEL SECURITY;
DROP TRIGGER IF EXISTS "timestamp_corrections_append_only" ON "timestamp_corrections";
CREATE TRIGGER "timestamp_corrections_append_only" BEFORE UPDATE OR DELETE ON "timestamp_corrections"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

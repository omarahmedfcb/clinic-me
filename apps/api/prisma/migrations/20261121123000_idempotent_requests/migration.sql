-- OFFLINE-ASSESSMENT §6 (ruled 2026-11-21): a write resent after a dropped connection carries the same Idempotency-Key and is answered
-- from here, never run twice. A technical cache of one day, per user: the write it guards is audited itself, so this table is not.
CREATE TABLE "idempotent_requests" (
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "key" UUID NOT NULL,
    "request_hash" TEXT NOT NULL,
    "status_code" INTEGER,
    "response_body" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),
    CONSTRAINT "idempotent_requests_pkey" PRIMARY KEY ("user_id", "key"),
    CONSTRAINT "idempotent_requests_completed_whole" CHECK (("status_code" IS NULL) = ("completed_at" IS NULL))
);
CREATE INDEX "idempotent_requests_tenant_id_created_at_idx" ON "idempotent_requests"("tenant_id", "created_at");
ALTER TABLE "idempotent_requests" ADD CONSTRAINT "idempotent_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "idempotent_requests" ADD CONSTRAINT "idempotent_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE idempotent_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotent_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON idempotent_requests
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
REVOKE TRUNCATE ON idempotent_requests FROM clinic_os_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON idempotent_requests TO clinic_os_app;

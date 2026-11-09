-- G2c (ruled 2026-11-08): images and PDF on operator messages, as on team threads. One stored object per file, shared by
-- every clinic of a send; each receiving clinic reads its own copy row under its own RLS, written by the definer only.

-- Every message of one send carries the same batch; files belong to the batch. Earlier messages have none and carry no files.
ALTER TABLE "operator_messages" ADD COLUMN "batch_id" UUID;
CREATE INDEX "operator_messages_batch_id_idx" ON "operator_messages"("batch_id");

-- The vendor's record of each file: platform-only, like operator_messages.
CREATE TABLE "operator_message_files" (
    "id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "operator_message_files_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "operator_message_files_storage_key_key" UNIQUE ("storage_key"),
    CONSTRAINT "operator_message_files_size_cap" CHECK ("size_bytes" > 0 AND "size_bytes" <= 5242880),
    CONSTRAINT "operator_message_files_type" CHECK ("content_type" IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf')),
    CONSTRAINT "operator_message_files_operator_key" CHECK ("storage_key" LIKE 'team/operator/%'),
    CONSTRAINT "operator_message_files_file_name_present" CHECK (btrim("file_name") <> '' AND char_length("file_name") <= 200)
);
CREATE INDEX "operator_message_files_batch_id_idx" ON "operator_message_files"("batch_id");
ALTER TABLE "operator_message_files" ADD CONSTRAINT "operator_message_files_uploaded_by_fkey"
    FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "operator_message_files" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "operator_message_files" FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_only ON "operator_message_files" USING (is_active_platform_admin()) WITH CHECK (is_active_platform_admin());
GRANT SELECT, INSERT ON operator_message_files TO clinic_os_app;
CREATE TRIGGER operator_message_files_audit AFTER INSERT OR UPDATE OR DELETE ON operator_message_files
  FOR EACH ROW EXECUTE FUNCTION audit_platform_row_change();
CREATE TRIGGER operator_message_files_append_only BEFORE UPDATE OR DELETE ON operator_message_files
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Only the operator who sent the batch attaches to it, and at most three files a batch: the database's refusal too.
CREATE FUNCTION enforce_operator_message_file() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := NULLIF(current_setting('app.current_actor_id', true), '')::uuid;
BEGIN
  IF NEW.uploaded_by IS DISTINCT FROM v_actor
     OR NOT EXISTS (SELECT 1 FROM operator_messages m WHERE m.batch_id = NEW.batch_id AND m.sender_id = v_actor) THEN
    RAISE EXCEPTION 'operator message files: only the message''s own sender attaches to it' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (SELECT count(*) FROM operator_message_files f WHERE f.batch_id = NEW.batch_id) >= 3 THEN
    RAISE EXCEPTION 'operator message files: a message carries at most 3 files' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION enforce_operator_message_file() OWNER TO clinic_os_definer;
CREATE TRIGGER operator_message_files_guard BEFORE INSERT ON operator_message_files
  FOR EACH ROW EXECUTE FUNCTION enforce_operator_message_file();

-- Each receiving clinic's copy of a file, under that clinic's RLS. Written by the definer only: the app role reads it.
CREATE TABLE "operator_message_clinic_files" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "operator_message_clinic_files_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "operator_message_clinic_files_file_id_message_id_key" ON "operator_message_clinic_files"("file_id", "message_id");
CREATE INDEX "operator_message_clinic_files_tenant_id_message_id_idx" ON "operator_message_clinic_files"("tenant_id", "message_id");
ALTER TABLE "operator_message_clinic_files" ADD CONSTRAINT "operator_message_clinic_files_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "operator_message_clinic_files" ADD CONSTRAINT "operator_message_clinic_files_message_id_fkey"
    FOREIGN KEY ("message_id") REFERENCES "operator_messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "operator_message_clinic_files" ADD CONSTRAINT "operator_message_clinic_files_file_id_fkey"
    FOREIGN KEY ("file_id") REFERENCES "operator_message_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE operator_message_clinic_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE operator_message_clinic_files FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON operator_message_clinic_files
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
GRANT SELECT ON operator_message_clinic_files TO clinic_os_app;
REVOKE INSERT, UPDATE, DELETE ON operator_message_clinic_files FROM clinic_os_app;
CREATE TRIGGER operator_message_clinic_files_audit AFTER INSERT OR UPDATE OR DELETE ON operator_message_clinic_files
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER operator_message_clinic_files_append_only BEFORE UPDATE OR DELETE ON operator_message_clinic_files
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

GRANT SELECT ON operator_message_files TO clinic_os_definer;
GRANT SELECT, INSERT ON operator_message_clinic_files TO clinic_os_definer;
CREATE POLICY definer_reads ON operator_message_files FOR SELECT TO clinic_os_definer USING (true);
CREATE POLICY definer_reads ON operator_message_clinic_files FOR SELECT TO clinic_os_definer USING (true);
CREATE POLICY definer_delivers ON operator_message_clinic_files FOR INSERT TO clinic_os_definer WITH CHECK (true);

-- One copy row per message of the batch that reached a clinic: the clinics deliver_operator_message() gave a copy to.
CREATE FUNCTION deliver_operator_message_file(p_file_id uuid) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid;
  v_is_admin boolean;
  v_count integer;
BEGIN
  v_actor_id := NULLIF(current_setting('app.current_actor_id', true), '')::uuid;
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'deliver_operator_message_file() requires a bound actor'
      USING HINT = 'Call it inside withPlatformActor(). See SCHEMA-DECISIONS.md D16.', ERRCODE = 'raise_exception';
  END IF;
  SELECT u.is_platform_admin AND u.status = 'ACTIVE' INTO v_is_admin FROM users u WHERE u.id = v_actor_id;
  IF v_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'deliver_operator_message_file() refused: actor % is not an active platform admin', v_actor_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  INSERT INTO operator_message_clinic_files (id, tenant_id, message_id, file_id, file_name, content_type, size_bytes, storage_key)
  SELECT uuid_generate_v7(), r.tenant_id, r.message_id, f.id, f.file_name, f.content_type, f.size_bytes, f.storage_key
    FROM operator_message_files f
    JOIN operator_messages m ON m.batch_id = f.batch_id
    JOIN (SELECT DISTINCT tenant_id, message_id FROM operator_message_recipients) r ON r.message_id = m.id
   WHERE f.id = p_file_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION deliver_operator_message_file(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION deliver_operator_message_file(uuid) TO clinic_os_app;
ALTER FUNCTION deliver_operator_message_file(uuid) OWNER TO clinic_os_definer;

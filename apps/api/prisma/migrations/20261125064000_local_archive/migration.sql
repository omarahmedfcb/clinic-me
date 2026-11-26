-- LOCAL-ARCHIVE-DESIGN §4, §12: attachments above the clinic's size kept on a doctor's own computer, the devices holding them, and the
-- removal of an attachment, cloud or device, by its uploader before the visit is completed: kept as removed, with who and when.
ALTER TABLE tenants ADD COLUMN local_archive_threshold_bytes INTEGER NOT NULL DEFAULT 10485760;
ALTER TABLE tenants ADD CONSTRAINT tenants_local_archive_threshold_within_cap
  CHECK (local_archive_threshold_bytes BETWEEN 1048576 AND 10485760);

ALTER TABLE attachments ADD COLUMN removed_at TIMESTAMPTZ(6);
ALTER TABLE attachments ADD COLUMN removed_by_user_id UUID;
ALTER TABLE attachments ADD CONSTRAINT "attachments_removed_by_user_id_fkey" FOREIGN KEY ("removed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE attachments ADD CONSTRAINT attachments_removal_pair CHECK ((removed_at IS NULL) = (removed_by_user_id IS NULL));

CREATE TABLE "archive_devices" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "key_hash" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "created_by_membership_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retired_at" TIMESTAMPTZ(6),
    CONSTRAINT "archive_devices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT archive_devices_key_hash_hex CHECK (key_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT archive_devices_label_length CHECK (btrim(label) = label AND char_length(label) BETWEEN 1 AND 60)
);
CREATE INDEX "archive_devices_tenant_id_idx" ON "archive_devices"("tenant_id");
CREATE UNIQUE INDEX archive_devices_live_key ON archive_devices (tenant_id, key_hash) WHERE retired_at IS NULL;
ALTER TABLE "archive_devices" ADD CONSTRAINT "archive_devices_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "archive_devices" ADD CONSTRAINT "archive_devices_created_by_membership_id_fkey" FOREIGN KEY ("created_by_membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "archive_entries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "visit_id" UUID,
    "membership_id" UUID NOT NULL,
    "uploaded_by_user_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "category" "AttachmentCategory" NOT NULL,
    "file_name" TEXT NOT NULL,
    "folder_name" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "sha256" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMPTZ(6),
    "removed_by_user_id" UUID,
    CONSTRAINT "archive_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT archive_entries_sha256_hex CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    CONSTRAINT archive_entries_size CHECK (size_bytes > 0 AND size_bytes <= 9007199254740991),
    CONSTRAINT archive_entries_names CHECK (char_length(file_name) BETWEEN 1 AND 255 AND char_length(folder_name) BETWEEN 1 AND 255
      AND char_length(path) BETWEEN 1 AND 1024 AND char_length(mime_type) <= 255),
    CONSTRAINT archive_entries_removal_pair CHECK ((removed_at IS NULL) = (removed_by_user_id IS NULL))
);
CREATE INDEX "archive_entries_tenant_id_patient_id_idx" ON "archive_entries"("tenant_id", "patient_id");
CREATE INDEX "archive_entries_device_id_idx" ON "archive_entries"("device_id");
CREATE UNIQUE INDEX archive_entries_one_live_file ON archive_entries (tenant_id, patient_id, sha256) WHERE removed_at IS NULL;
ALTER TABLE "archive_entries" ADD CONSTRAINT "archive_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "archive_entries" ADD CONSTRAINT "archive_entries_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "archive_entries" ADD CONSTRAINT "archive_entries_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "archive_entries" ADD CONSTRAINT "archive_entries_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "archive_entries" ADD CONSTRAINT "archive_entries_uploaded_by_user_id_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "archive_entries" ADD CONSTRAINT "archive_entries_removed_by_user_id_fkey" FOREIGN KEY ("removed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "archive_entries" ADD CONSTRAINT "archive_entries_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "archive_devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION guard_attachment_removal() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.removed_at IS NOT NULL AND (NEW.removed_at IS DISTINCT FROM OLD.removed_at OR NEW.removed_by_user_id IS DISTINCT FROM OLD.removed_by_user_id) THEN
    RAISE EXCEPTION '%: a removal is written once and never undone', TG_TABLE_NAME USING ERRCODE = 'check_violation', CONSTRAINT = 'attachment_removed_once';
  END IF;
  IF OLD.removed_at IS NULL AND NEW.removed_at IS NOT NULL THEN
    IF NEW.removed_by_user_id IS DISTINCT FROM NEW.uploaded_by_user_id THEN
      RAISE EXCEPTION '%: only the doctor who attached it removes it', TG_TABLE_NAME USING ERRCODE = 'check_violation', CONSTRAINT = 'attachment_removed_by_uploader';
    END IF;
    IF NEW.visit_id IS NULL OR NOT EXISTS (SELECT 1 FROM visits v WHERE v.id = NEW.visit_id AND v.status = 'DRAFT') THEN
      RAISE EXCEPTION '%: an attachment is removed only from a visit not yet completed', TG_TABLE_NAME USING ERRCODE = 'check_violation', CONSTRAINT = 'attachment_removed_before_completion';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER attachments_removal BEFORE UPDATE ON attachments FOR EACH ROW EXECUTE FUNCTION guard_attachment_removal();
CREATE TRIGGER archive_entries_removal BEFORE UPDATE ON archive_entries FOR EACH ROW EXECUTE FUNCTION guard_attachment_removal();

CREATE FUNCTION guard_archive_entry_update() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (to_jsonb(NEW) - 'removed_at' - 'removed_by_user_id') <> (to_jsonb(OLD) - 'removed_at' - 'removed_by_user_id') THEN
    RAISE EXCEPTION 'archive_entries: only the removal is written after creation'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'archive_entries_frozen';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER archive_entries_frozen BEFORE UPDATE ON archive_entries FOR EACH ROW EXECUTE FUNCTION guard_archive_entry_update();

CREATE FUNCTION guard_archive_device_update() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.tenant_id <> OLD.tenant_id OR NEW.created_by_membership_id <> OLD.created_by_membership_id OR NEW.created_at <> OLD.created_at
     OR (OLD.retired_at IS NOT NULL AND NEW IS DISTINCT FROM OLD) THEN
    RAISE EXCEPTION 'archive_devices: a device keeps its clinic, maker and creation, and a retired device is never changed'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'archive_devices_frozen';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER archive_devices_frozen BEFORE UPDATE ON archive_devices FOR EACH ROW EXECUTE FUNCTION guard_archive_device_update();

ALTER TABLE archive_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE archive_devices FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON archive_devices USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
ALTER TABLE archive_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE archive_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON archive_entries USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON archive_devices, archive_entries TO clinic_os_app;
REVOKE DELETE, TRUNCATE ON archive_devices, archive_entries FROM clinic_os_app;

CREATE TRIGGER archive_devices_audit AFTER INSERT OR UPDATE OR DELETE ON archive_devices FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER archive_entries_audit AFTER INSERT OR UPDATE OR DELETE ON archive_entries FOR EACH ROW EXECUTE FUNCTION audit_row_change();

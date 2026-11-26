-- Reverses 20261125064000_local_archive. Refuses while any device entry or removal exists: neither record is ever dropped.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM archive_entries) OR EXISTS (SELECT 1 FROM attachments WHERE removed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'device entries or removed attachments exist; this migration is not reversed over them';
  END IF;
END;
$$;
DROP TABLE archive_entries;
DROP TABLE archive_devices;
DROP TRIGGER attachments_removal ON attachments;
DROP FUNCTION guard_attachment_removal();
DROP FUNCTION guard_archive_entry_update();
DROP FUNCTION guard_archive_device_update();
ALTER TABLE attachments DROP CONSTRAINT attachments_removal_pair;
ALTER TABLE attachments DROP CONSTRAINT "attachments_removed_by_user_id_fkey";
ALTER TABLE attachments DROP COLUMN removed_by_user_id;
ALTER TABLE attachments DROP COLUMN removed_at;
ALTER TABLE tenants DROP CONSTRAINT tenants_local_archive_threshold_within_cap;
ALTER TABLE tenants DROP COLUMN local_archive_threshold_bytes;

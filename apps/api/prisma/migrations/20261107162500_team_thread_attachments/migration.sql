-- G2b: images and PDF on NOMED team messages, in their own small store apart from patient attachments (Q13 answered
-- 2026-11-01). The row is the record; the bytes live under a `team/` key in a store that is never the attachments store.

CREATE TABLE "team_thread_attachments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "team_thread_attachments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "team_thread_attachments_storage_key_key" UNIQUE ("storage_key"),
    -- The cap is the database's too: 5 MB, images and PDF only, a key that can only name the team store.
    CONSTRAINT "team_thread_attachments_size_cap" CHECK ("size_bytes" > 0 AND "size_bytes" <= 5242880),
    CONSTRAINT "team_thread_attachments_type" CHECK ("content_type" IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf')),
    CONSTRAINT "team_thread_attachments_team_key" CHECK ("storage_key" LIKE 'team/%'),
    CONSTRAINT "team_thread_attachments_file_name_present" CHECK (btrim("file_name") <> '' AND char_length("file_name") <= 200)
);
CREATE INDEX "team_thread_attachments_message_id_idx" ON "team_thread_attachments"("message_id");
ALTER TABLE "team_thread_attachments" ADD CONSTRAINT "team_thread_attachments_thread_fkey"
    FOREIGN KEY ("tenant_id", "thread_id") REFERENCES "team_threads"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "team_thread_attachments" ADD CONSTRAINT "team_thread_attachments_message_id_fkey"
    FOREIGN KEY ("message_id") REFERENCES "team_thread_messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "team_thread_attachments" ADD CONSTRAINT "team_thread_attachments_uploaded_by_fkey"
    FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE team_thread_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_thread_attachments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON team_thread_attachments
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
GRANT SELECT, INSERT ON team_thread_attachments TO clinic_os_app;
GRANT SELECT, INSERT ON team_thread_attachments TO clinic_os_definer;
CREATE POLICY definer_reads ON team_thread_attachments FOR SELECT TO clinic_os_definer USING (true);
CREATE POLICY definer_writes ON team_thread_attachments FOR INSERT TO clinic_os_definer WITH CHECK (true);
CREATE TRIGGER team_thread_attachments_audit AFTER INSERT OR UPDATE OR DELETE ON team_thread_attachments
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();
CREATE TRIGGER team_thread_attachments_append_only BEFORE UPDATE OR DELETE ON team_thread_attachments
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Only the message's own author attaches to it, and only to a message of that thread: a reply cannot gain another's file.
CREATE FUNCTION enforce_team_attachment_author() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := NULLIF(current_setting('app.current_actor_id', true), '')::uuid;
BEGIN
  IF NEW.uploaded_by IS DISTINCT FROM v_actor OR NOT EXISTS (
    SELECT 1 FROM team_thread_messages m
     WHERE m.id = NEW.message_id AND m.thread_id = NEW.thread_id AND m.tenant_id = NEW.tenant_id AND m.author_user_id = v_actor
  ) THEN
    RAISE EXCEPTION 'team attachments: only the message''s own author attaches to it' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION enforce_team_attachment_author() OWNER TO clinic_os_definer;
CREATE TRIGGER team_thread_attachments_author BEFORE INSERT ON team_thread_attachments
  FOR EACH ROW EXECUTE FUNCTION enforce_team_attachment_author();

-- The operator's attaching and reading, binding no tenant: the platform_team_* shape.
CREATE FUNCTION platform_team_attach(p_thread_id uuid, p_message_id uuid, p_id uuid, p_file_name text, p_content_type text,
                                     p_size_bytes integer, p_storage_key text) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := NULLIF(current_setting('app.current_actor_id', true), '')::uuid;
  v_tenant uuid;
BEGIN
  SELECT th.tenant_id INTO v_tenant FROM team_threads th WHERE th.id = p_thread_id;
  IF v_tenant IS NULL THEN RETURN false; END IF;
  INSERT INTO team_thread_attachments (id, tenant_id, thread_id, message_id, file_name, content_type, size_bytes, storage_key, uploaded_by)
  VALUES (p_id, v_tenant, p_thread_id, p_message_id, p_file_name, p_content_type, p_size_bytes, p_storage_key, v_actor);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION platform_team_attach(uuid, uuid, uuid, text, text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_team_attach(uuid, uuid, uuid, text, text, integer, text) TO clinic_os_app;
ALTER FUNCTION platform_team_attach(uuid, uuid, uuid, text, text, integer, text) OWNER TO clinic_os_definer;

CREATE FUNCTION platform_team_attachments(p_thread_id uuid)
RETURNS TABLE (id uuid, message_id uuid, file_name text, content_type text, size_bytes integer, storage_key text, created_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid;
  v_is_admin boolean;
BEGIN
  v_actor_id := NULLIF(current_setting('app.current_actor_id', true), '')::uuid;
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'platform_team_attachments() requires a bound actor'
      USING HINT = 'Call it inside withPlatformActor(). See SCHEMA-DECISIONS.md D16.', ERRCODE = 'raise_exception';
  END IF;
  SELECT u.is_platform_admin AND u.status = 'ACTIVE' INTO v_is_admin FROM users u WHERE u.id = v_actor_id;
  IF v_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'platform_team_attachments() refused: actor % is not an active platform admin', v_actor_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT a.id, a.message_id, a.file_name, a.content_type, a.size_bytes, a.storage_key, a.created_at
    FROM team_thread_attachments a WHERE a.thread_id = p_thread_id ORDER BY a.created_at, a.id;
END;
$$;
REVOKE ALL ON FUNCTION platform_team_attachments(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_team_attachments(uuid) TO clinic_os_app;
ALTER FUNCTION platform_team_attachments(uuid) OWNER TO clinic_os_definer;

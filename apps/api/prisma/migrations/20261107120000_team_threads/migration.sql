-- G2a: NOMED team messages become two-way (ruling D amended 2026-11-07). A thread is one clinic's conversation with the team;
-- every table is append-only and audited, and a thread's state is derived from its rows, never stored.

CREATE TYPE "TeamSide" AS ENUM ('TEAM', 'CLINIC');

CREATE TABLE "team_threads" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "started_by" "TeamSide" NOT NULL,
    -- The operator message an admin replied to, when the thread began as a reply.
    "origin_message_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "team_threads_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "team_threads_tenant_id_id_key" UNIQUE ("tenant_id", "id")
);
CREATE INDEX "team_threads_tenant_id_created_at_idx" ON "team_threads"("tenant_id", "created_at");
ALTER TABLE "team_threads" ADD CONSTRAINT "team_threads_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "team_threads" ADD CONSTRAINT "team_threads_origin_message_id_fkey"
    FOREIGN KEY ("origin_message_id") REFERENCES "operator_messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "team_thread_messages" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "side" "TeamSide" NOT NULL,
    "author_user_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "team_thread_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "team_thread_messages_body_size" CHECK (btrim("body") <> '' AND char_length("body") <= 4000)
);
CREATE INDEX "team_thread_messages_thread_id_created_at_idx" ON "team_thread_messages"("thread_id", "created_at");
ALTER TABLE "team_thread_messages" ADD CONSTRAINT "team_thread_messages_thread_fkey"
    FOREIGN KEY ("tenant_id", "thread_id") REFERENCES "team_threads"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "team_thread_messages" ADD CONSTRAINT "team_thread_messages_author_user_id_fkey"
    FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "team_thread_closures" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "closed_by" UUID NOT NULL,
    "closed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "team_thread_closures_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "team_thread_closures_thread_id_closed_at_idx" ON "team_thread_closures"("thread_id", "closed_at");
ALTER TABLE "team_thread_closures" ADD CONSTRAINT "team_thread_closures_thread_fkey"
    FOREIGN KEY ("tenant_id", "thread_id") REFERENCES "team_threads"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "team_thread_closures" ADD CONSTRAINT "team_thread_closures_closed_by_fkey"
    FOREIGN KEY ("closed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One row each time an admin opens a thread; the bell counts team messages newer than that admin's latest.
CREATE TABLE "team_thread_reads" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "team_thread_reads_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "team_thread_reads_thread_id_user_id_read_at_idx" ON "team_thread_reads"("thread_id", "user_id", "read_at");
ALTER TABLE "team_thread_reads" ADD CONSTRAINT "team_thread_reads_thread_fkey"
    FOREIGN KEY ("tenant_id", "thread_id") REFERENCES "team_threads"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "team_thread_reads" ADD CONSTRAINT "team_thread_reads_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['team_threads', 'team_thread_messages', 'team_thread_closures', 'team_thread_reads'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)$p$, t);
    EXECUTE format('GRANT SELECT, INSERT ON %I TO clinic_os_app', t);
    EXECUTE format('GRANT SELECT, INSERT ON %I TO clinic_os_definer', t);
    EXECUTE format('CREATE POLICY definer_reads ON %I FOR SELECT TO clinic_os_definer USING (true)', t);
    EXECUTE format('CREATE POLICY definer_writes ON %I FOR INSERT TO clinic_os_definer WITH CHECK (true)', t);
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION audit_row_change()', t || '_audit', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_mutation()', t || '_append_only', t);
  END LOOP;
END $$;

-- Who may speak for whom: the author is the bound actor; only an active operator writes as the team, and only an active
-- owner or admin of that clinic writes as the clinic. A thread opened, a message written or a thread closed all pass here.
CREATE FUNCTION enforce_team_author() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := NULLIF(current_setting('app.current_actor_id', true), '')::uuid;
  v_author uuid;
  v_side "TeamSide";
BEGIN
  IF TG_TABLE_NAME = 'team_threads' THEN
    v_author := v_actor;
    v_side := NEW.started_by;
  ELSIF TG_TABLE_NAME = 'team_thread_messages' THEN
    v_author := NEW.author_user_id;
    v_side := NEW.side;
  ELSE
    v_author := NEW.closed_by;
    v_side := 'TEAM';
  END IF;
  IF v_actor IS NULL OR v_author IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'team messages: the author must be the bound actor' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_side = 'TEAM' THEN
    IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = v_actor AND u.is_platform_admin AND u.status = 'ACTIVE') THEN
      RAISE EXCEPTION 'team messages: only an active platform operator writes as the team' USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM memberships m WHERE m.tenant_id = NEW.tenant_id AND m.user_id = v_actor
                    AND m.status = 'ACTIVE' AND m.role IN ('OWNER', 'ADMIN')) THEN
    RAISE EXCEPTION 'team messages: only an active owner or admin of the clinic writes as the clinic' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION enforce_team_author() OWNER TO clinic_os_definer;
CREATE TRIGGER team_threads_author BEFORE INSERT ON team_threads FOR EACH ROW EXECUTE FUNCTION enforce_team_author();
CREATE TRIGGER team_thread_messages_author BEFORE INSERT ON team_thread_messages FOR EACH ROW EXECUTE FUNCTION enforce_team_author();
CREATE TRIGGER team_thread_closures_author BEFORE INSERT ON team_thread_closures FOR EACH ROW EXECUTE FUNCTION enforce_team_author();

-- A thread's state: CLOSED when a closure is newer than its last message, else NEW when the clinic spoke last, ANSWERED when
-- the team did. A clinic message after a closure reopens it.
CREATE FUNCTION team_thread_state(p_thread_id uuid) RETURNS text
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN (SELECT max(c.closed_at) FROM team_thread_closures c WHERE c.thread_id = p_thread_id)
         >= COALESCE((SELECT max(m.created_at) FROM team_thread_messages m WHERE m.thread_id = p_thread_id), '-infinity') THEN 'CLOSED'
    WHEN (SELECT m.side FROM team_thread_messages m WHERE m.thread_id = p_thread_id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) = 'TEAM' THEN 'ANSWERED'
    ELSE 'NEW'
  END
$$;
GRANT EXECUTE ON FUNCTION team_thread_state(uuid) TO clinic_os_app, clinic_os_definer;

-- The operator's inbox across clinics, and one thread's messages with their authors: the platform_* definer shape.
CREATE FUNCTION platform_team_threads()
RETURNS TABLE (id uuid, tenant_id uuid, clinic_name text, state text, started_by "TeamSide", messages integer,
               last_message_at timestamptz, last_body text, answered_by_name text, created_at timestamptz)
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
    RAISE EXCEPTION 'platform_team_threads() requires a bound actor'
      USING HINT = 'Call it inside withPlatformActor(). See SCHEMA-DECISIONS.md D16.', ERRCODE = 'raise_exception';
  END IF;
  SELECT u.is_platform_admin AND u.status = 'ACTIVE' INTO v_is_admin FROM users u WHERE u.id = v_actor_id;
  IF v_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'platform_team_threads() refused: actor % is not an active platform admin', v_actor_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT th.id, th.tenant_id, t.name, team_thread_state(th.id), th.started_by,
         (SELECT count(*)::int FROM team_thread_messages m WHERE m.thread_id = th.id),
         last.created_at, last.body,
         (SELECT u.full_name FROM team_thread_messages m JOIN users u ON u.id = m.author_user_id
           WHERE m.thread_id = th.id AND m.side = 'TEAM' ORDER BY m.created_at DESC, m.id DESC LIMIT 1),
         th.created_at
    FROM team_threads th
    JOIN tenants t ON t.id = th.tenant_id
    LEFT JOIN LATERAL (SELECT m.created_at, m.body FROM team_thread_messages m WHERE m.thread_id = th.id
                        ORDER BY m.created_at DESC, m.id DESC LIMIT 1) last ON true
   ORDER BY last.created_at DESC NULLS LAST;
END;
$$;
REVOKE ALL ON FUNCTION platform_team_threads() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_team_threads() TO clinic_os_app;
ALTER FUNCTION platform_team_threads() OWNER TO clinic_os_definer;

CREATE FUNCTION platform_team_thread_messages(p_thread_id uuid)
RETURNS TABLE (id uuid, side "TeamSide", author_name text, body text, created_at timestamptz)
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
    RAISE EXCEPTION 'platform_team_thread_messages() requires a bound actor'
      USING HINT = 'Call it inside withPlatformActor(). See SCHEMA-DECISIONS.md D16.', ERRCODE = 'raise_exception';
  END IF;
  SELECT u.is_platform_admin AND u.status = 'ACTIVE' INTO v_is_admin FROM users u WHERE u.id = v_actor_id;
  IF v_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'platform_team_thread_messages() refused: actor % is not an active platform admin', v_actor_id
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT m.id, m.side, u.full_name, m.body, m.created_at
    FROM team_thread_messages m JOIN users u ON u.id = m.author_user_id
   WHERE m.thread_id = p_thread_id
   ORDER BY m.created_at, m.id;
END;
$$;
REVOKE ALL ON FUNCTION platform_team_thread_messages(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_team_thread_messages(uuid) TO clinic_os_app;
ALTER FUNCTION platform_team_thread_messages(uuid) OWNER TO clinic_os_definer;

-- The operator's two writes, binding no tenant: a reply as the team, and closing a thread. The author guard above still runs.
CREATE FUNCTION platform_team_reply(p_thread_id uuid, p_body text) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := NULLIF(current_setting('app.current_actor_id', true), '')::uuid;
  v_tenant uuid;
  v_id uuid := uuid_generate_v7();
BEGIN
  SELECT th.tenant_id INTO v_tenant FROM team_threads th WHERE th.id = p_thread_id;
  IF v_tenant IS NULL THEN RETURN NULL; END IF;
  INSERT INTO team_thread_messages (id, tenant_id, thread_id, side, author_user_id, body)
  VALUES (v_id, v_tenant, p_thread_id, 'TEAM', v_actor_id, p_body);
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION platform_team_reply(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_team_reply(uuid, text) TO clinic_os_app;
ALTER FUNCTION platform_team_reply(uuid, text) OWNER TO clinic_os_definer;

CREATE FUNCTION platform_team_close(p_thread_id uuid) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := NULLIF(current_setting('app.current_actor_id', true), '')::uuid;
  v_tenant uuid;
BEGIN
  SELECT th.tenant_id INTO v_tenant FROM team_threads th WHERE th.id = p_thread_id;
  IF v_tenant IS NULL THEN RETURN false; END IF;
  INSERT INTO team_thread_closures (id, tenant_id, thread_id, closed_by) VALUES (uuid_generate_v7(), v_tenant, p_thread_id, v_actor_id);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION platform_team_close(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_team_close(uuid) TO clinic_os_app;
ALTER FUNCTION platform_team_close(uuid) OWNER TO clinic_os_definer;

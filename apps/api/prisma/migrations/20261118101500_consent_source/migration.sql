-- WhatsApp consent at the desk (ruled 2026-11-18): every consent row says where it came from, and a revocation recorded at the desk
-- carries its reason. Existing rows were all given in the WhatsApp chat; no default afterwards, so every writer names its source.
ALTER TABLE consents ADD COLUMN source TEXT;
SELECT set_config('app.current_actor_id', system_actor_id()::text, false);
UPDATE consents SET source = 'WHATSAPP_CHAT';
SELECT set_config('app.current_actor_id', '', false);
ALTER TABLE consents ALTER COLUMN source SET NOT NULL;
ALTER TABLE consents ADD COLUMN reason TEXT;
ALTER TABLE consents ADD CONSTRAINT consents_source_known
    CHECK (source IN ('WHATSAPP_CHAT', 'DESK_VERBAL', 'DESK_REVOKED', 'WHATSAPP_STOP'));
ALTER TABLE consents ADD CONSTRAINT consents_desk_revocation_has_reason
    CHECK (source <> 'DESK_REVOKED' OR (granted = false AND reason IS NOT NULL AND btrim(reason) <> ''));
ALTER TABLE consents ADD CONSTRAINT consents_revocation_not_granted
    CHECK (source NOT IN ('DESK_REVOKED', 'WHATSAPP_STOP') OR granted = false);

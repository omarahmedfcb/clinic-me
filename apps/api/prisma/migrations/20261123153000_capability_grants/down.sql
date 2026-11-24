-- Reverses 20261123153000_capability_grants. Refuses while any grant row exists: a revocation in force must not silently lapse.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM membership_capability_grants) THEN
    RAISE EXCEPTION 'capability_grants down refused: grant rows exist';
  END IF;
END;
$$;
DROP FUNCTION membership_capability_overrides(uuid, uuid);
DROP TABLE "membership_capability_grants";
DROP FUNCTION enforce_capability_grant_role();
DROP TYPE "CapabilityGrantEffect";
DELETE FROM _prisma_migrations WHERE migration_name = '20261123153000_capability_grants';

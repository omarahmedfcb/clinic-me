-- Reverses 20261123094500_sign_in_refusals. Refuses while any refusal is recorded: a security record is never dropped. Its audit rows stay.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM sign_in_refusals) THEN
    RAISE EXCEPTION 'sign_in_refusals down refused: refusals are recorded';
  END IF;
END;
$$;
DROP FUNCTION record_sign_in_refusal(uuid, text, text, text, "SignInRefusalReason");
DROP TABLE "sign_in_refusals";
DROP TYPE "SignInRefusalReason";
DELETE FROM _prisma_migrations WHERE migration_name = '20261123094500_sign_in_refusals';

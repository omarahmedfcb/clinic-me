-- Reverses 20261103090700_subscription_pass_first_run. Refuses once a report is confirmed: that is a record of who allowed the worker to act.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM subscription_pass_reports WHERE confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'subscription pass down: a confirmation is recorded, and it is the record of who let the worker act.';
  END IF;
END
$$;
DROP FUNCTION confirm_subscription_pass(text, text);
DROP FUNCTION subscription_pass_gate(text, jsonb);
DROP TABLE "subscription_pass_reports";

DELETE FROM _prisma_migrations WHERE migration_name = '20261103090700_subscription_pass_first_run';

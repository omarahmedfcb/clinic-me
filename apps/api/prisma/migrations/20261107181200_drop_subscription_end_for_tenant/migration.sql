-- Ruled 2026-11-07: Omar's subscription_end_for_tenant(uuid) returned any clinic's renewal date for any id, to the app role.
-- Nothing calls it; #254's subscription_end_for_admin() is the scoped read. Dropped everywhere, guarded by definer-dates spec.
DROP FUNCTION IF EXISTS subscription_end_for_tenant(uuid);

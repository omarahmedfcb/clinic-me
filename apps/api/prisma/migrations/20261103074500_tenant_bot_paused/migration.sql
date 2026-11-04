-- From #204 (Omar): the clinic's bot is silent while it has no subscription range or the range has not begun; staff sign-in is
-- untouched. Idempotent, as the live server may already hold Omar's same column. The expiry pass sets it; nothing else writes it.
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "bot_paused" BOOLEAN NOT NULL DEFAULT false;

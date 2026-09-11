-- Phase 5, PR 8+9 — the review queue's record, and Q19's unallocated payment.
-- `PHASE-5-PLAN.md` PR 8 and PR 9.
--
-- ## Who reviewed a line, and when
--
-- Ruling 2 gives the doctor the price and admin the review queue. A boolean that simply flips from
-- true to false answers "was it reviewed" and loses "by whom, and when" — which is the question
-- anyone auditing a corrected price actually asks, and the same reason `visit_charges` records the
-- person who authorised a discount rather than a flag saying one was authorised.
--
-- `needs_review` stays, because it is what the queue reads. These two columns are what the queue
-- writes.

SELECT set_config('app.current_actor_id', system_actor_id()::text, false);

ALTER TABLE "visit_charge_lines" ADD COLUMN "reviewed_by_user_id" UUID;
ALTER TABLE "visit_charge_lines" ADD COLUMN "reviewed_at" TIMESTAMPTZ(6);
-- What the price was before admin corrected it. Null when nothing was corrected. Medical and
-- financial records are never overwritten without trace (CLAUDE.md): a corrected line keeps the
-- figure the doctor entered, so a reviewer's change is visible rather than inferred.
ALTER TABLE "visit_charge_lines" ADD COLUMN "price_before_review_minor" INTEGER;

ALTER TABLE "visit_charge_lines"
    ADD CONSTRAINT "visit_charge_lines_reviewed_by_fkey"
    FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A review is a person and an instant together, or neither. Half of one is a row nobody can read.
ALTER TABLE "visit_charge_lines"
    ADD CONSTRAINT "visit_charge_lines_review_is_whole"
    CHECK (("reviewed_by_user_id" IS NULL) = ("reviewed_at" IS NULL));

-- A line that still needs review cannot already have been reviewed. The queue reads `needs_review`,
-- and a reviewed line sitting in it would be reviewed again by whoever opens it next.
ALTER TABLE "visit_charge_lines"
    ADD CONSTRAINT "visit_charge_lines_reviewed_lines_leave_the_queue"
    CHECK (NOT ("needs_review" AND "reviewed_at" IS NOT NULL));

CREATE INDEX "visit_charge_lines_reviewed_at_idx"
    ON "visit_charge_lines" ("tenant_id", "reviewed_at");

SELECT set_config('app.current_actor_id', '', false);

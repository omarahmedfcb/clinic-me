import { prisma } from "../../src/prisma/client.ts";
import { systemActor } from "../../src/modules/audit/system-actor.ts";
import { listActiveMemberships } from "../../src/modules/auth/user-lookup.ts";
import {
  CLINICS,
  DUAL_ROLE_STAFF_PHONE,
  resolveReferenceDate,
  SEED_PASSWORD,
  SHARED_STAFF_PHONE,
} from "./blueprint.ts";

import { seedClinical } from "./seed-clinical.ts";
import { seedStaff } from "./seed-staff.ts";
import { RESEED_INSTRUCTIONS } from "./reseed-instructions.ts";

/**
 * Development seed. `npm run seed`.
 *
 * ── On re-running ────────────────────────────────────────────────────────────────────────────
 * This script is safely re-runnable, but it is not re-seedable, and the difference is worth
 * understanding because it follows from the system's own guarantees rather than from laziness.
 *
 * A seeded tenant cannot be deleted. Three independent things block it, verified by trying:
 *
 *   1. `appointment_events` is append-only (D5) -- its BEFORE UPDATE OR DELETE trigger raises for
 *      every role, so the seeded appointment history cannot be removed. In practice this is the
 *      first wall you hit.
 *   2. `audit_logs` is append-only too, and every insert this script makes fires the audit
 *      trigger, so a seeded tenant owns audit rows from its first membership onwards.
 *   3. `audit_logs.tenant_id` references `tenants` with ON DELETE RESTRICT (D18), so even an
 *      otherwise-empty tenant is pinned by the audit rows describing it.
 *
 * That is the medical-records guarantee working exactly as designed, on data that happens to be
 * fake. It is not a limitation of this script and there is no flag that would get past it.
 *
 * So "idempotent" here means: if the seed has already run, do nothing and say so. It does not mean
 * "wipe and start over", because wiping is structurally impossible. To genuinely re-seed, discard
 * the database — the recipe is `RESEED_INSTRUCTIONS` in `./reseed-instructions.ts`, and it is
 * deliberately **not** repeated here. It was, until 2026-09-07, and the copy in this comment and
 * the copy in the printed string were both missing the same step, which is what two copies are
 * for. `seed-reseed-instructions.spec.ts` now fails the build if a second copy reappears.
 *
 * ── Why it goes through withTenant() ─────────────────────────────────────────────────────────
 * Because there is no other way in, and that is the point. The tenant-scoping extension throws
 * without a bound tenant context, and the audit trigger raises without a bound actor, so a seed
 * that "just inserted rows" would have to bypass the application's own rules to work -- and would
 * then be proving nothing about them. Unattended writes use the seeded system actor, the same
 * identity ARCHITECTURE.md §9's nightly job uses.
 */

function summarise(label: string, value: string | number): string {
  return `  ${label.padEnd(22, " ")} ${String(value)}`;
}

async function main(): Promise<void> {
  const startedAt = Date.now();

  const existing = await prisma.tenant.findMany({
    where: { slug: { in: CLINICS.map((clinic) => clinic.slug) } },
    select: { slug: true, name: true },
  });

  if (existing.length > 0) {
    console.log("Seed data is already present. Nothing to do.\n");
    for (const tenant of existing) {
      console.log(summarise(tenant.slug, tenant.name));
    }
    console.log(
      "\nThis seed is re-runnable but not re-seedable: seeded tenants own append-only audit_logs\n" +
        "rows referencing them with ON DELETE RESTRICT, so they cannot be deleted. To start over,\n" +
        "discard the database volume:\n\n" +
        `${RESEED_INSTRUCTIONS}\n`,
    );
    return;
  }

  const actor = await systemActor();

  // Not `new Date()`. The generated world is built around a pinned instant so that two runs on
  // different days produce the same data -- see SEED_REFERENCE_DATE in blueprint.ts. `Date.now()`
  // still appears below, but only to time the run for the console; it never reaches the data.
  const referenceDate = resolveReferenceDate();

  console.log(`Seeding ${CLINICS.length} clinics as the system actor (${actor.userId}).\n`);

  console.log(`Reference date: ${referenceDate.toISOString()}`);

  let phoneBase = 60_000_000;
  for (const clinic of CLINICS) {
    const clinicStartedAt = Date.now();

    // Schedule templates must already be valid when the oldest generated appointment happens,
    // hence backdating a clear margin before the 90-day history window.
    const scheduleValidFrom = new Date(referenceDate.getTime() - 200 * 86_400_000);
    const staff = await seedStaff(clinic, actor, scheduleValidFrom, referenceDate);
    const totals = await seedClinical(clinic, staff, actor, referenceDate, phoneBase);
    phoneBase += 1_000_000;

    const seconds = ((Date.now() - clinicStartedAt) / 1000).toFixed(1);
    console.log(`${clinic.name}  (${clinic.slug})`);
    console.log(summarise("tenant id", staff.tenantId));
    // "memberships", not "accounts": since 2026-09-06 one person can hold two of them in one
    // clinic, and this clinic seeds exactly that -- the owner is also the receptionist. Counting
    // five accounts where there are four people is the kind of figure nobody re-measures.
    console.log(summarise("staff memberships", clinic.staff.length));
    console.log(summarise("doctors", staff.doctorKeys.length));
    console.log(summarise("services", staff.serviceIds.length));
    console.log(summarise("patients", totals.patients));
    console.log(summarise("appointments", totals.appointments));
    console.log(summarise("visits", totals.visits));
    console.log(summarise("payments", totals.payments));
    console.log(summarise("took", `${seconds}s`));
    console.log("");
  }

  console.log("Sign in with any seeded account:");
  console.log(summarise("password", SEED_PASSWORD));

  await describeSwitcherAccount(
    SHARED_STAFF_PHONE,
    "one person, two clinics -- the switcher moves between tenants",
  );
  await describeSwitcherAccount(
    DUAL_ROLE_STAFF_PHONE,
    "one person, two roles in ONE clinic -- the switcher moves between memberships",
  );
  console.log(`\nDone in ${((Date.now() - startedAt) / 1000).toFixed(1)}s.`);
}

/**
 * Prints the memberships behind one seeded phone number, with the role on every line.
 *
 * The role is not decoration. Two seeded accounts exercise the membership switcher and they
 * exercise different halves of it: the shared doctor holds one membership in each of two clinics,
 * while the single-doctor clinic's owner holds two memberships in the *same* clinic. Without the
 * role printed, the second reads as a duplicated line rather than as the case it exists to prove.
 *
 * Read through list_active_memberships_for_user(), not a nested `memberships` include.
 * `memberships` is RLS-protected (D15) and this runs outside any tenant context, so a nested
 * include would silently return zero rows -- RLS failing closed, exactly as intended. The
 * SECURITY DEFINER function is the sanctioned way to ask "which tenants does this user belong
 * to?", a question that by definition precedes knowing the tenant.
 */
async function describeSwitcherAccount(phoneE164: string, why: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { phoneE164 },
    select: { id: true, fullName: true },
  });
  if (user === null) return;

  const memberships = await listActiveMemberships(user.id);
  console.log(`\n${user.fullName} (${phoneE164}) -- ${why}:`);
  for (const membership of memberships) {
    console.log(summarise("", `${membership.tenantName}  --  ${membership.role}`));
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    console.error("\nSeed failed.\n");
    console.error(error);
    await prisma.$disconnect();
    process.exitCode = 1;
  });

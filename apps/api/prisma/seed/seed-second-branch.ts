// Branches step 7: one seeded clinic gets a second ACTIVE branch, so a review build shows a multi-branch clinic beside a
// single-branch one. Written after the clinical rows, which therefore all stay in the default branch, and never reads the clock.
import { uuidv7 } from "uuidv7";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withTenant } from "../../src/prisma/with-tenant.ts";
import { type ClinicBlueprint, WORKING_WEEKDAYS } from "./blueprint.ts";
import { dateOnly, timeOnly } from "./zoned-time.ts";

/** Raises a single-branch clinic's limit as the operator does, history row included, so its admin can add a branch. */
export async function seedBranchLimit(clinic: ClinicBlueprint, staff: { tenantId: string }, actor: ActorContext): Promise<void> {
  if (clinic.maxBranches === undefined || clinic.secondBranch !== undefined) return;
  const limit = clinic.maxBranches;
  await withTenant(staff.tenantId, actor, async (tx) => {
    await tx.tenant.update({ where: { id: staff.tenantId }, data: { maxBranches: limit } });
    await tx.branchLimitChange.create({ data: injected({ id: uuidv7(), previousLimit: 1, newLimit: limit, reason: "seed: room to add a branch for review", changedBy: actor.userId }) });
  });
}

/** A PENDING request to raise the limit, from the clinic's owner, dated a day before the reference date (never the clock). */
export async function seedLimitRequest(clinic: ClinicBlueprint, staff: { tenantId: string; userIdByKey: Map<string, string> }, actor: ActorContext, referenceDate: Date): Promise<void> {
  const request = clinic.pendingLimitRequest;
  if (request === undefined) return;
  const requestedBy = staff.userIdByKey.get("owner");
  if (requestedBy === undefined) throw new Error(`seedLimitRequest: clinic "${clinic.slug}" has no owner.`);
  await withTenant(staff.tenantId, actor, (tx) =>
    tx.branchRequest.create({ data: injected({ id: uuidv7(), requestedLimit: request.requestedLimit, note: request.note, requestedBy, createdAt: new Date(referenceDate.getTime() - 86_400_000) }) }));
}

export async function seedSecondBranch(
  clinic: ClinicBlueprint,
  staff: { tenantId: string; doctorIdByKey: Map<string, string> },
  actor: ActorContext,
  scheduleValidFrom: Date,
): Promise<string | null> {
  const branch = clinic.secondBranch;
  if (branch === undefined) return null;
  const doctorId = staff.doctorIdByKey.get(branch.doctorKey);
  if (doctorId === undefined) throw new Error(`seedSecondBranch: clinic "${clinic.slug}" names unknown doctor key "${branch.doctorKey}".`);

  const branchId = uuidv7();
  await withTenant(staff.tenantId, actor, async (tx) => {
    // As the operator raises a limit (changeBranchLimit): the new limit and its history row. Raising opens no grace.
    await tx.tenant.update({ where: { id: staff.tenantId }, data: { maxBranches: 2 } });
    await tx.branchLimitChange.create({ data: injected({ id: uuidv7(), previousLimit: 1, newLimit: 2, reason: "seed: a multi-branch clinic for review", changedBy: actor.userId }) });
    await tx.branch.create({
      data: injected({ id: branchId, name: branch.name, nameEn: branch.nameEn, address: branch.address, addressEn: branch.addressEn, phone: branch.phone,
        printedWorkingHours: branch.printedWorkingHours, receiptPrefix: branch.receiptPrefix, invoicePrefix: branch.invoicePrefix }),
    });
    const validFrom = dateOnly(scheduleValidFrom.getUTCFullYear(), scheduleValidFrom.getUTCMonth() + 1, scheduleValidFrom.getUTCDate());
    for (const weekday of WORKING_WEEKDAYS) {
      await tx.scheduleTemplate.create({
        data: injected({ id: uuidv7(), branchId, doctorId, weekday, startTime: timeOnly(branch.shift.startHour, 0), endTime: timeOnly(branch.shift.endHour, 0), validFrom, validTo: null }),
      });
    }
    const gone = branch.suspended;
    if (gone !== undefined) {
      // Suspended a fixed span after the schedules began, never "now": the seed does not read the clock.
      await tx.branch.create({
        data: injected({ id: uuidv7(), name: gone.name, nameEn: gone.nameEn, address: gone.address, phone: gone.phone, receiptPrefix: gone.receiptPrefix,
          invoicePrefix: gone.invoicePrefix, status: "SUSPENDED", suspendedAt: new Date(scheduleValidFrom.getTime() + 100 * 86_400_000), suspensionReason: "seed: closed for review" }),
      });
    }
  });
  return branchId;
}

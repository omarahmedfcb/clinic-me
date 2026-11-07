// G1a: the operator sets a clinic's allowed doctor count, as branches 6.1 sets max_branches: the limit and its history row
// in one transaction under the clinic's row lock. Lowering it deactivates nothing (ruled 2026-11-04); no grace.
import { uuidv7 } from "uuidv7";
import { injected } from "../../prisma/injected.ts";
import { withPlatformActor, withTenant, type ActorContext, type TransactionClient } from "../../prisma/with-tenant.ts";
import { packageFor, type CommercialPackage } from "./commercial-package.ts";
import type { LimitChange } from "./platform-branch-limit-view.ts";
import type { ClinicResult } from "./platform-clinics.ts";

export interface DoctorLimit {
  maxDoctors: number;
  previousLimit: number;
  package: CommercialPackage;
}

export interface DoctorLimitView {
  maxDoctors: number;
  activeDoctors: number;
  package: CommercialPackage;
  history: LimitChange[];
}

type Changed = { ok: true; value: DoctorLimit & { changeId: string } } | { ok: false; code: "NOT_FOUND" | "ALREADY_IN_THAT_STATE"; previousLimit?: number };

/** Inside a transaction bound to the clinic: lock its row, write the new limit and its history row. */
export async function changeDoctorLimit(tx: TransactionClient, tenantId: string, actor: ActorContext, maxDoctors: number, reason: string): Promise<Changed> {
  const locked = await tx.$queryRaw<{ max_doctors: number }[]>`SELECT max_doctors FROM tenants WHERE id = ${tenantId}::uuid FOR UPDATE`;
  const previousLimit = locked[0]?.max_doctors;
  if (previousLimit === undefined) return { ok: false, code: "NOT_FOUND" };
  if (previousLimit === maxDoctors) return { ok: false, code: "ALREADY_IN_THAT_STATE", previousLimit };

  await tx.tenant.update({ where: { id: tenantId }, data: { maxDoctors } });
  const changeId = uuidv7();
  await tx.doctorLimitChange.create({ data: injected({ id: changeId, previousLimit, newLimit: maxDoctors, reason, changedBy: actor.userId }) });
  return { ok: true, value: { maxDoctors, previousLimit, package: packageFor(maxDoctors), changeId } };
}

export async function setDoctorLimit(
  actor: ActorContext,
  tenantId: string,
  input: { maxDoctors: number; reason: string },
): Promise<ClinicResult<DoctorLimit>> {
  const reason = input.reason.trim();
  if (reason === "") return { ok: false, code: "REASON_REQUIRED", params: {} };

  return withTenant<ClinicResult<DoctorLimit>>(tenantId, actor, async (tx) => {
    const changed = await changeDoctorLimit(tx, tenantId, actor, input.maxDoctors, reason);
    if (changed.ok) {
      const { changeId: _changeId, ...value } = changed.value;
      return { ok: true as const, value };
    }
    return changed.code === "NOT_FOUND"
      ? { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "clinic" as const } }
      : { ok: false as const, code: "ALREADY_IN_THAT_STATE" as const, params: { status: String(changed.previousLimit) } };
  });
}

/** Read through definer functions: the platform binds no tenant to read (platform-tenant-bindings.spec.ts). */
export async function viewDoctorLimit(actor: ActorContext, tenantId: string): Promise<DoctorLimitView | null> {
  return withPlatformActor(actor, async (tx) => {
    const tenant = await tx.tenant.findFirst({ where: { id: tenantId }, select: { maxDoctors: true } });
    if (tenant === null) return null;
    const active = await tx.$queryRaw<{ n: number }[]>`SELECT platform_active_doctors(${tenantId}::uuid) AS n`;
    const history = await tx.$queryRaw<LimitChange[]>`
      SELECT id, previous_limit AS "previousLimit", new_limit AS "newLimit", reason, changed_by_name AS "changedByName", changed_at AS "changedAt"
        FROM platform_doctor_limit_changes(${tenantId}::uuid)`;
    return { maxDoctors: tenant.maxDoctors, activeDoctors: Number(active[0]?.n ?? 0), package: packageFor(tenant.maxDoctors), history };
  });
}

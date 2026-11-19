// CHARTS-DESIGN §13.6: a clinic's diet templates, a library. Its author or an admin edits or archives one in place; anyone else's edit saves
// their own copy. «خاص بي» hides one from everyone but its author, and a hidden template answers as missing.
import { uuidv7 } from "uuidv7";
import type { RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type TransactionClient } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { recordAccess } from "../records/record-access.ts";
import type { DietPlan } from "./diet-totals.ts";
import { resolvePlan } from "./food-lines.ts";
import { planProblems } from "./plan-input.ts";

type Code = "NOT_FOUND" | "FIELD_OUT_OF_RANGE" | "RECORD_NOT_YOUR_SPECIALTY" | "DIET_TEMPLATE_NOT_YOURS";
export type TemplateResult<T> = { ok: true; value: T } | { ok: false; refusal: { code: Code; params: RefusalParams } };
export interface DietTemplateView { id: string; name: string; authorName: string; mine: boolean; private: boolean; mayEdit: boolean; plan: DietPlan; updatedAt: string }
export interface TemplateInput { name: string; private: boolean; plan: unknown }

const ADMIN_ROLES = new Set(["ADMIN", "OWNER"]);
const refuse = <T>(code: Code, params: RefusalParams = {}): TemplateResult<T> => ({ ok: false, refusal: { code, params } });
const visibleTo = (caller: CallerContext) => ({ archivedAt: null, OR: [{ private: false }, { authorUserId: caller.actor.userId }] });

function shown(caller: CallerContext, row: { id: string; name: string; private: boolean; plan: unknown; updatedAt: Date; authorUserId: string; authorUser: { fullName: string } }): DietTemplateView {
  const mine = row.authorUserId === caller.actor.userId;
  return { id: row.id, name: row.name, authorName: row.authorUser.fullName, mine, private: row.private, mayEdit: mine || ADMIN_ROLES.has(caller.role), plan: row.plan as DietPlan, updatedAt: row.updatedAt.toISOString() };
}
const SELECT = { id: true, name: true, private: true, plan: true, updatedAt: true, authorUserId: true, authorUser: { select: { fullName: true } } } as const;

async function checked(tx: TransactionClient, input: TemplateInput): Promise<{ plan: DietPlan; name: string } | { fields: string[] }> {
  const name = input.name.trim();
  const parsed = planProblems(input.plan);
  const fields = [...(name === "" || name.length > 120 ? ["name"] : []), ...parsed.fields];
  if (fields.length > 0 || parsed.plan === null) return { fields };
  const resolved = await resolvePlan(tx, parsed.plan);
  return "missing" in resolved ? { fields: resolved.missing } : { plan: resolved.plan, name };
}

export async function listTemplates(caller: CallerContext): Promise<TemplateResult<DietTemplateView[]>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const access = await recordAccess(tx, caller, "nutrition");
    if (access !== null) return { ok: false as const, refusal: access };
    const rows = await tx.dietTemplate.findMany({ where: visibleTo(caller), orderBy: [{ name: "asc" }, { id: "asc" }], select: SELECT });
    return { ok: true as const, value: rows.map((row) => shown(caller, row)) };
  });
}

export async function createTemplate(caller: CallerContext, input: TemplateInput): Promise<TemplateResult<DietTemplateView>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const access = await recordAccess(tx, caller, "nutrition");
    if (access !== null) return { ok: false as const, refusal: access };
    const valid = await checked(tx, input);
    if ("fields" in valid) return refuse<DietTemplateView>("FIELD_OUT_OF_RANGE", { fields: valid.fields });
    const id = uuidv7();
    await tx.dietTemplate.create({ data: injected({ id, name: valid.name, authorUserId: caller.actor.userId, private: input.private, plan: JSON.parse(JSON.stringify(valid.plan)) }) });
    return { ok: true as const, value: shown(caller, await tx.dietTemplate.findUniqueOrThrow({ where: { id }, select: SELECT })) };
  });
}

export async function updateTemplate(caller: CallerContext, id: string, input: TemplateInput | { archive: true }): Promise<TemplateResult<DietTemplateView | null>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const access = await recordAccess(tx, caller, "nutrition");
    if (access !== null) return { ok: false as const, refusal: access };
    const found = await tx.dietTemplate.findFirst({ where: { id, ...visibleTo(caller) }, select: { authorUserId: true } });
    if (found === null) return refuse<DietTemplateView | null>("NOT_FOUND", { resource: "dietTemplate" });
    const mayEdit = found.authorUserId === caller.actor.userId || ADMIN_ROLES.has(caller.role);
    if ("archive" in input) {
      if (!mayEdit) return refuse<DietTemplateView | null>("DIET_TEMPLATE_NOT_YOURS");
      await tx.dietTemplate.update({ where: { id }, data: { archivedAt: new Date() } });
      return { ok: true as const, value: null };
    }
    const valid = await checked(tx, input);
    if ("fields" in valid) return refuse<DietTemplateView | null>("FIELD_OUT_OF_RANGE", { fields: valid.fields });
    const plan = JSON.parse(JSON.stringify(valid.plan));
    if (!mayEdit) {
      // Another doctor's edit is their own copy (founder's review, 2026-11-19): a library, so the original is never written over.
      const copyId = uuidv7();
      await tx.dietTemplate.create({ data: injected({ id: copyId, name: valid.name, authorUserId: caller.actor.userId, private: input.private, plan }) });
      return { ok: true as const, value: shown(caller, await tx.dietTemplate.findUniqueOrThrow({ where: { id: copyId }, select: SELECT })) };
    }
    const row = await tx.dietTemplate.update({ where: { id }, data: { name: valid.name, private: input.private, plan }, select: SELECT });
    return { ok: true as const, value: shown(caller, row) };
  });
}

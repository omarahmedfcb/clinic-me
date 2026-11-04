// Step 8 (BRANCHES-DESIGN §9 A): the clinic admin creates, edits and suspends branches, within the operator's max_branches.
// Never deleted. The database holds the limit and the prefix rules; this maps their refusals and adds the future-bookings one.
import { uuidv7 } from "uuidv7";
import { todayInClinic } from "../../common/clinic-time.ts";
import type { RefusalCode, RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type ActorContext } from "../../prisma/with-tenant.ts";
import { LIVE_STATUSES } from "../appointments/domain/transition.ts";
import { normalisePhone } from "../auth/phone.ts";
import { openExceptionReview } from "./exception-review.ts";

export interface AdminCaller {
  tenantId: string;
  actor: ActorContext;
}

export type AdminResult<T> = { ok: true; value: T } | { ok: false; code: RefusalCode; params: RefusalParams };

export interface BranchFields {
  name: string;
  nameEn?: string | null;
  address: string;
  addressEn?: string | null;
  phone: string;
  secondaryPhone?: string | null;
  printedWorkingHours?: string | null;
  receiptPrefix?: string | null;
  invoicePrefix?: string | null;
}

const VIEW = {
  id: true, name: true, nameEn: true, address: true, addressEn: true, phone: true, secondaryPhone: true, printedWorkingHours: true,
  receiptPrefix: true, invoicePrefix: true, isDefault: true, status: true, suspendedAt: true, suspensionReason: true,
  nextReceiptNumber: true, nextInvoiceNumber: true,
} as const;

export async function listBranches(caller: AdminCaller) {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { maxBranches: true } });
    const branches = await tx.branch.findMany({ select: VIEW, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
    const undecided = await tx.branchExceptionReview.groupBy({ by: ["branchId"], where: { decision: null }, _count: { _all: true } });
    const pending = new Map(undecided.map((row) => [row.branchId, row._count._all]));
    return {
      maxBranches: tenant.maxBranches,
      branches: branches.map(({ nextReceiptNumber, nextInvoiceNumber, ...b }) => ({
        ...b, prefixesFixed: nextReceiptNumber > 1 || nextInvoiceNumber > 1, pendingReviews: pending.get(b.id) ?? 0,
      })),
    };
  });
}

/** The database's refusals, named by the constraint that refused. Anything else is not ours to translate. */
function refusalFor(error: unknown, maxBranches: () => Promise<number>): Promise<{ ok: false; code: RefusalCode; params: RefusalParams }> | null {
  const text = error instanceof Error ? error.message : "";
  if (text.includes("branches_within_max_branches") || text.includes("branch limit reached")) {
    return maxBranches().then((limit) => ({ ok: false as const, code: "BRANCH_LIMIT_REACHED" as const, params: { limit } }));
  }
  if (text.includes("branches_prefix_fixed_once_used") || text.includes("prefix is fixed")) {
    return Promise.resolve({ ok: false as const, code: "PREFIX_FIXED" as const, params: {} });
  }
  if (text.includes("branches_tenant_id_receipt_prefix_key") || text.includes("branches_tenant_id_invoice_prefix_key")) {
    return Promise.resolve({ ok: false as const, code: "PREFIX_TAKEN" as const, params: {} });
  }
  if (text.includes("branches_one_unprefixed") || text.includes("branches_prefixes_not_blank")) {
    return Promise.resolve({ ok: false as const, code: "INVALID_FIELD" as const, params: { field: "receiptPrefix" as const } });
  }
  return null;
}

const tidy = (value: string | null | undefined): string | null | undefined => (value === undefined ? undefined : value === null ? null : value.trim() || null);

type Country = "EG" | "SA" | "AE";
const INVALID_PHONE = { ok: false as const, code: "INVALID_PHONE" as const, params: {} };

/** E.164 with the clinic's country as the hint (CLAUDE.md); null when a typed number does not parse. */
function phones(input: Partial<BranchFields>, country: Country): { phone?: string; secondaryPhone?: string | null } | null {
  const out: { phone?: string; secondaryPhone?: string | null } = {};
  if (input.phone !== undefined) {
    const phone = normalisePhone(input.phone, country);
    if (phone === null) return null;
    out.phone = phone;
  }
  if (input.secondaryPhone !== undefined) {
    const raw = tidy(input.secondaryPhone);
    const secondary = raw == null ? null : normalisePhone(raw, country);
    if (raw != null && secondary === null) return null;
    out.secondaryPhone = secondary;
  }
  return out;
}

export async function createBranch(caller: AdminCaller, input: BranchFields): Promise<AdminResult<{ id: string; reviewCount: number; activeBranches: number }>> {
  try {
    return await withTenant(caller.tenantId, caller.actor, async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { timezone: true, country: true } });
      const parsed = phones(input, tenant.country as Country);
      if (parsed === null || parsed.phone === undefined) return INVALID_PHONE;
      const id = uuidv7();
      await tx.branch.create({
        data: injected({
          id, name: input.name.trim(), nameEn: tidy(input.nameEn) ?? null, address: input.address.trim(), addressEn: tidy(input.addressEn) ?? null,
          phone: parsed.phone, secondaryPhone: parsed.secondaryPhone ?? null, printedWorkingHours: tidy(input.printedWorkingHours) ?? null,
          receiptPrefix: tidy(input.receiptPrefix) ?? null, invoicePrefix: tidy(input.invoicePrefix) ?? null,
        }),
      });
      // §4.4, 6.6: every future-dated exception is put to the clinic, in the creating transaction.
      const reviewCount = await openExceptionReview(tx, id, todayInClinic(tenant.timezone));
      const activeBranches = await tx.branch.count({ where: { status: "ACTIVE" } });
      return { ok: true as const, value: { id, reviewCount, activeBranches } };
    });
  } catch (error) {
    const refused = refusalFor(error, () => currentLimit(caller));
    if (refused === null) throw error;
    return refused;
  }
}

export async function updateBranch(caller: AdminCaller, branchId: string, input: Partial<BranchFields>): Promise<AdminResult<{ id: string }>> {
  try {
    return await withTenant(caller.tenantId, caller.actor, async (tx) => {
      if ((await tx.branch.count({ where: { id: branchId } })) === 0) return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "branch" as const } };
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { country: true } });
      const parsed = phones(input, tenant.country as Country);
      if (parsed === null) return INVALID_PHONE;
      await tx.branch.update({
        where: { id: branchId },
        data: {
          ...(input.name === undefined ? {} : { name: input.name.trim() }),
          ...(input.nameEn === undefined ? {} : { nameEn: tidy(input.nameEn) ?? null }),
          ...(input.address === undefined ? {} : { address: input.address.trim() }),
          ...(input.addressEn === undefined ? {} : { addressEn: tidy(input.addressEn) ?? null }),
          ...parsed,
          ...(input.printedWorkingHours === undefined ? {} : { printedWorkingHours: tidy(input.printedWorkingHours) ?? null }),
          ...(input.receiptPrefix === undefined ? {} : { receiptPrefix: tidy(input.receiptPrefix) ?? null }),
          ...(input.invoicePrefix === undefined ? {} : { invoicePrefix: tidy(input.invoicePrefix) ?? null }),
        },
      });
      return { ok: true as const, value: { id: branchId } };
    });
  } catch (error) {
    const refused = refusalFor(error, () => currentLimit(caller));
    if (refused === null) throw error;
    return refused;
  }
}

/** Suspend, never delete. Refused while live bookings are ahead in the branch: they are moved first, from the book. */
export async function suspendBranch(caller: AdminCaller, branchId: string, reason: string, now: Date): Promise<AdminResult<{ id: string }>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const branch = await tx.branch.findFirst({ where: { id: branchId }, select: { status: true } });
    if (branch === null) return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "branch" as const } };
    if (branch.status !== "ACTIVE") return { ok: false as const, code: "ALREADY_IN_THAT_STATE" as const, params: { status: branch.status } };
    if ((await tx.branch.count({ where: { status: "ACTIVE" } })) <= 1) return { ok: false as const, code: "LAST_ACTIVE_BRANCH" as const, params: {} };
    const ahead = await tx.appointment.findMany({
      where: { branchId, scheduledStart: { gte: now }, status: { in: [...LIVE_STATUSES] } },
      select: { scheduledStart: true },
      orderBy: { scheduledStart: "asc" },
    });
    if (ahead.length > 0) {
      return { ok: false as const, code: "BRANCH_HAS_FUTURE_BOOKINGS" as const, params: { count: ahead.length, at: ahead[0]!.scheduledStart.toISOString() } };
    }
    await tx.branch.update({ where: { id: branchId }, data: { status: "SUSPENDED", suspendedAt: now, suspensionReason: reason.trim() } });
    return { ok: true as const, value: { id: branchId } };
  });
}

async function currentLimit(caller: AdminCaller): Promise<number> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => (await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { maxBranches: true } })).maxBranches);
}

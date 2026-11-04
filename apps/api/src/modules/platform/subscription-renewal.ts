// From #204 (Omar): a manual renewal, paid outside the platform. The range paid for is merged into the clinic's current one
// (`planSubscription`); a gap after a running range is refused, and a clinic stopped by its expiry is reactivated.
import type { RefusalParams } from "../../common/refusals.ts";
import { withPlatformActor, type ActorContext } from "../../prisma/with-tenant.ts";
import { saveClientFile } from "./platform-client-file.ts";
import { setClinicSuspension } from "./platform-clinics.ts";
import { planSubscription, SUBSCRIPTION_EXPIRED_REASON } from "./subscription-dates.ts";

export type RenewalRefusal = "NOT_FOUND" | "INVALID_DATE_RANGE" | "DATE_IN_PAST" | "SUBSCRIPTION_GAP";
export type RenewalResult = { ok: true; value: { subscriptionStartsOn: string; renewalOn: string } } | { ok: false; code: RenewalRefusal; params: RefusalParams };

const day = (value: Date | null | undefined): string | null => (value ? value.toISOString().slice(0, 10) : null);

export async function renewSubscription(actor: ActorContext, tenantId: string, input: { startsOn: string; endsOn: string }, now: Date = new Date()): Promise<RenewalResult> {
  const { tenant, file } = await withPlatformActor(actor, async (tx) => ({
    tenant: await tx.tenant.findFirst({ where: { id: tenantId }, select: { timezone: true, status: true, suspensionReason: true } }),
    file: await tx.platformClinicFile.findFirst({ where: { tenantId }, select: { subscriptionStartsOn: true, renewalOn: true } }),
  }));
  if (tenant === null) return { ok: false, code: "NOT_FOUND", params: { resource: "clinic" } };

  const plan = planSubscription({ startsOn: day(file?.subscriptionStartsOn), endsOn: day(file?.renewalOn) }, input, now, tenant.timezone);
  if (!plan.ok) return { ok: false, code: plan.code, params: { field: plan.field } };

  const saved = await saveClientFile(actor, tenantId, { subscriptionStartsOn: plan.startsOn, renewalOn: plan.endsOn });
  if (!saved.ok) return { ok: false, code: saved.code === "NOT_FOUND" ? "NOT_FOUND" : "INVALID_DATE_RANGE", params: saved.params };
  // A clinic stopped by its expiry is reactivated; one suspended for any other reason stays suspended: that was somebody's choice.
  if (tenant.status === "SUSPENDED" && tenant.suspensionReason === SUBSCRIPTION_EXPIRED_REASON) {
    await setClinicSuspension(actor, tenantId, { suspended: false });
  }
  return { ok: true, value: { subscriptionStartsOn: plan.startsOn, renewalOn: plan.endsOn } };
}

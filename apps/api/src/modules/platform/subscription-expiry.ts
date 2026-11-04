// From #204 (Omar): once a clinic's explicit last paid day has passed in its own timezone, the outbound worker suspends it (SUBSCRIPTION_EXPIRED).
// Ruled 2026-11-03: a clinic with no range is unlimited, and after each deploy every run only reports until an operator confirms that report.
import { Prisma } from "../../generated/prisma/client.ts";
import { withPlatformActor } from "../../prisma/with-tenant.ts";
import { systemActor } from "../audit/system-actor.ts";
import { setClinicSuspension } from "./platform-clinics.ts";
import { SUBSCRIPTION_EXPIRED_REASON, subscriptionPhase } from "./subscription-dates.ts";

export interface ExpiryPassResult {
  /** True until an operator confirms this deployed commit's report: nothing was changed, and `wouldSuspend` is the report. */
  reportOnly: boolean;
  wouldSuspend: string[];
  suspended: number;
}

/** The commit the worker runs; without one the label is fixed, so only the first deploy ever waits for a confirmation. */
export const workerCommit = (env: NodeJS.ProcessEnv = process.env): string => env["DEPLOYED_COMMIT"] || "not-recorded";

export async function runExpiryPass(now: Date, commit: string = workerCommit()): Promise<ExpiryPassResult> {
  const system = await systemActor();
  const { ranges, tenants } = await withPlatformActor(system, async (tx) => ({
    ranges: await tx.$queryRaw<{ tenant_id: string; starts_on: string; ends_on: string }[]>`SELECT tenant_id, starts_on, ends_on FROM subscription_ranges_for_worker()`,
    tenants: await tx.tenant.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true, timezone: true } }),
  }));
  const rangeOf = new Map(ranges.map((range) => [range.tenant_id, range]));

  // Only an explicit last day already past: a clinic with no range has no `range` here and is never touched.
  const toSuspend = tenants.filter((tenant) => {
    const range = rangeOf.get(tenant.id);
    return range !== undefined && subscriptionPhase(range.starts_on, range.ends_on, now, tenant.timezone) === "ENDED";
  });
  const wouldSuspend = toSuspend.map((tenant) => tenant.name);

  const confirmed = await withPlatformActor(system, async (tx) => {
    const report = { wouldSuspend } as Prisma.InputJsonValue;
    const rows = await tx.$queryRaw<{ confirmed: boolean }[]>`SELECT subscription_pass_gate(${commit}, ${JSON.stringify(report)}::jsonb) AS confirmed`;
    return rows[0]?.confirmed === true;
  });
  if (!confirmed) {
    console.info(`subscription-expiry: ${commit} not confirmed, report only. Would suspend: ${wouldSuspend.join(", ") || "none"}`);
    return { reportOnly: true, wouldSuspend, suspended: 0 };
  }

  let suspended = 0;
  for (const tenant of toSuspend) {
    try {
      const result = await setClinicSuspension(system, tenant.id, { suspended: true, reason: SUBSCRIPTION_EXPIRED_REASON });
      if (result.ok) suspended += 1;
    } catch (error) {
      console.error(`subscription-expiry: tenant ${tenant.id} failed:`, error);
    }
  }
  return { reportOnly: false, wouldSuspend, suspended };
}

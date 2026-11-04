// From #204 (Omar): an explicit last paid day already past suspends the clinic (SUBSCRIPTION_EXPIRED); an explicit start still ahead pauses its bot.
// Ruled 2026-11-03: a clinic with no range is unlimited, and after each deploy every run only reports until an operator confirms that report.
import { Prisma } from "../../generated/prisma/client.ts";
import { withPlatformActor } from "../../prisma/with-tenant.ts";
import { systemActor } from "../audit/system-actor.ts";
import { setClinicSuspension } from "./platform-clinics.ts";
import { botIsPausedIn, SUBSCRIPTION_EXPIRED_REASON, subscriptionPhase } from "./subscription-dates.ts";
import { isSubscriptionExempt } from "./subscription-exemption.ts";

export interface ExpiryPassResult {
  /** True until an operator confirms this deployed commit's report: nothing was changed, and the three lists are the report. */
  reportOnly: boolean;
  wouldSuspend: string[];
  wouldPause: string[];
  wouldResume: string[];
  suspended: number;
  botChanged: number;
}

/** The commit the worker runs; without one the label is fixed, so only the first deploy ever waits for a confirmation. */
export const workerCommit = (env: NodeJS.ProcessEnv = process.env): string => env["DEPLOYED_COMMIT"] || "not-recorded";

export async function runExpiryPass(now: Date, commit: string = workerCommit()): Promise<ExpiryPassResult> {
  const system = await systemActor();
  const { ranges, tenants } = await withPlatformActor(system, async (tx) => ({
    ranges: await tx.$queryRaw<{ tenant_id: string; starts_on: string; ends_on: string }[]>`SELECT tenant_id, starts_on, ends_on FROM subscription_ranges_for_worker()`,
    tenants: await tx.tenant.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true, timezone: true, botPaused: true, whatsappPhoneNumberId: true } }),
  }));
  const rangeOf = new Map(ranges.map((range) => [range.tenant_id, range]));

  const toSuspend: typeof tenants = [];
  const toSwitch: { tenant: (typeof tenants)[number]; pause: boolean }[] = [];
  for (const tenant of tenants) {
    const range = rangeOf.get(tenant.id);
    const phase = subscriptionPhase(range?.starts_on ?? null, range?.ends_on ?? null, now, tenant.timezone);
    if (phase === "ENDED") {
      toSuspend.push(tenant);
      continue;
    }
    // An env-wired test number never pauses; one paused before it was listed is resumed.
    const pause = !isSubscriptionExempt(tenant.whatsappPhoneNumberId) && botIsPausedIn(phase);
    if (pause !== tenant.botPaused) toSwitch.push({ tenant, pause });
  }
  const report = {
    wouldSuspend: toSuspend.map((tenant) => tenant.name),
    wouldPause: toSwitch.filter((change) => change.pause).map((change) => change.tenant.name),
    wouldResume: toSwitch.filter((change) => !change.pause).map((change) => change.tenant.name),
  };

  const confirmed = await withPlatformActor(system, async (tx) => {
    const stored = report as Prisma.InputJsonValue;
    const rows = await tx.$queryRaw<{ confirmed: boolean }[]>`SELECT subscription_pass_gate(${commit}, ${JSON.stringify(stored)}::jsonb) AS confirmed`;
    return rows[0]?.confirmed === true;
  });
  if (!confirmed) {
    console.info(
      `subscription-expiry: ${commit} not confirmed, report only. Would suspend: ${report.wouldSuspend.join(", ") || "none"}. ` +
        `Would pause the bot of: ${report.wouldPause.join(", ") || "none"}. Would resume: ${report.wouldResume.join(", ") || "none"}.`,
    );
    return { reportOnly: true, ...report, suspended: 0, botChanged: 0 };
  }

  let suspended = 0;
  let botChanged = 0;
  for (const tenant of toSuspend) {
    try {
      const result = await setClinicSuspension(system, tenant.id, { suspended: true, reason: SUBSCRIPTION_EXPIRED_REASON });
      if (result.ok) suspended += 1;
    } catch (error) {
      console.error(`subscription-expiry: tenant ${tenant.id} failed:`, error);
    }
  }
  for (const { tenant, pause } of toSwitch) {
    try {
      await withPlatformActor(system, (tx) => tx.tenant.update({ where: { id: tenant.id }, data: { botPaused: pause } }));
      botChanged += 1;
    } catch (error) {
      console.error(`subscription-bot: tenant ${tenant.id} failed:`, error);
    }
  }
  return { reportOnly: false, ...report, suspended, botChanged };
}

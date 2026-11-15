// HOME-DESIGN Q1 (ruled 2026-11-15): how many WhatsApp messages failed today in this clinic, as a count and nothing else.
// The day is the clinic's own, from its time zone; no patient, message or error text leaves this function.
import { todayInClinic } from "../../common/clinic-time.ts";
import { withTenant, type ActorContext } from "../../prisma/with-tenant.ts";
import { instantsForLocal } from "../appointments/domain/zoned-time.ts";

export async function countFailedToday(tenantId: string, actor: ActorContext, now: Date): Promise<{ date: string; failed: number }> {
  return withTenant(tenantId, actor, async (tx) => {
    const { timezone } = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { timezone: true } });
    const date = todayInClinic(timezone, now);
    const start = instantsForLocal(date, 0, timezone)[0] ?? new Date(`${date}T00:00:00Z`);
    const end = instantsForLocal(date, 24 * 60, timezone)[0] ?? new Date(start.getTime() + 86_400_000);
    const failed = await tx.outboundMessageIntent.count({ where: { status: "FAILED", failedAt: { gte: start, lt: end } } });
    return { date, failed };
  });
}

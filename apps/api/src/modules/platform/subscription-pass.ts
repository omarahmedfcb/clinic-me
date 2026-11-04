// Ruled 2026-11-03: the operator reads what the expiry pass would do after a deploy, fixes what it names, then confirms that deploy's
// report; until then every run only reports. Confirmation is a definer function recording who, when and how (console or CLI).
import { withPlatformActor, type ActorContext } from "../../prisma/with-tenant.ts";

export interface PassReport {
  deployedCommit: string;
  reportedAt: string;
  report: unknown;
  confirmedAt: string | null;
  confirmedByName: string | null;
  confirmedVia: string | null;
}

export async function listPassReports(actor: ActorContext): Promise<PassReport[]> {
  const rows = await withPlatformActor(actor, (tx) =>
    tx.subscriptionPassReport.findMany({ orderBy: { reportedAt: "desc" }, take: 20, include: { confirmer: { select: { fullName: true } } } }),
  );
  return rows.map((row) => ({
    deployedCommit: row.deployedCommit,
    reportedAt: row.reportedAt.toISOString(),
    report: row.report,
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    confirmedByName: row.confirmer?.fullName ?? null,
    confirmedVia: row.confirmedVia,
  }));
}

/** False when that commit has no report waiting: unknown, or already confirmed. */
export async function confirmPassReport(actor: ActorContext, commit: string, via: "console" | "cli"): Promise<boolean> {
  const rows = await withPlatformActor(actor, (tx) => tx.$queryRaw<{ confirmed: boolean }[]>`SELECT confirm_subscription_pass(${commit}, ${via}) AS confirmed`);
  return rows[0]?.confirmed === true;
}

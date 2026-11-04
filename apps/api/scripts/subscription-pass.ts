// Ruled 2026-11-03: Omar's side of the subscription pass. `report` prints what the worker would suspend, pause or resume for each
// unconfirmed deploy; `confirm <commit> <operator phone>` confirms as that active operator, recorded with who, when and "cli".
import { prisma } from "../src/prisma/client.ts";
import { loginCountry, normalisePhone } from "../src/modules/auth/phone.ts";
import { confirmPassReport, listPassReports } from "../src/modules/platform/subscription-pass.ts";

const actorOf = (userId: string) => ({ userId, ip: "cli", userAgent: "subscription-pass cli" });

async function main(): Promise<number> {
  const [command, commit, phone] = process.argv.slice(2);
  const usage = "usage: npm run subscription:pass -- report <operator phone> | confirm <commit> <operator phone>";
  const phoneArg = command === "report" ? commit : phone;
  const e164 = phoneArg === undefined ? null : normalisePhone(phoneArg, loginCountry());
  const operator = e164 === null ? null : await prisma.user.findFirst({ where: { phoneE164: e164, isPlatformAdmin: true, status: "ACTIVE" }, select: { id: true } });
  if (operator === null || (command !== "report" && command !== "confirm") || (command === "confirm" && commit === undefined)) {
    console.error(operator === null && phoneArg !== undefined ? "No active operator has that phone number." : usage);
    return 2;
  }

  if (command === "report") {
    const waiting = (await listPassReports(actorOf(operator.id))).filter((row) => row.confirmedAt === null);
    if (waiting.length === 0) console.log("No report is waiting for confirmation.");
    for (const row of waiting) console.log(`${row.deployedCommit} (reported ${row.reportedAt}): ${JSON.stringify(row.report)}`);
    return 0;
  }
  const confirmed = await confirmPassReport(actorOf(operator.id), commit as string, "cli");
  console.log(confirmed ? `${commit}: confirmed. The worker acts from its next run.` : `${commit}: no report is waiting for that commit.`);
  return confirmed ? 0 : 1;
}

main().then(
  async (code) => {
    await prisma.$disconnect();
    process.exit(code);
  },
  async (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    await prisma.$disconnect();
    process.exit(1);
  },
);

// From #204: the expiry pass suspends a clinic once its last paid day has passed in its own timezone, leaves running and unranged
// clinics alone, refuses a manual reactivation of an expired one, and a renewal reactivates only a clinic its expiry stopped.
import { randomUUID } from "node:crypto";
import { uuidv7 } from "uuidv7";
import { setClinicSuspension } from "../../src/modules/platform/platform-clinics.ts";
import { SUBSCRIPTION_EXPIRED_REASON } from "../../src/modules/platform/subscription-dates.ts";
import { runExpiryPass } from "../../src/modules/platform/subscription-expiry.ts";
import { renewSubscription } from "../../src/modules/platform/subscription-renewal.ts";
import { confirmPassReport, listPassReports } from "../../src/modules/platform/subscription-pass.ts";
import { getBookableClinic } from "../../src/modules/webchat/webchat-clinics.ts";
import { prisma } from "../../src/prisma/client.ts";
import { withPlatformActor } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestTenant, createTestUser, deleteTestUser, makeOperator } from "./fixtures.ts";

// 22:30 UTC on 2 Nov is 3 Nov in Cairo: a range ending on 2 Nov has ended there, though not yet in UTC.
const NOW = new Date("2026-11-02T22:30:00Z");

describe("the subscription expiry pass (#204)", () => {
  let operatorId = "";
  const op = () => actorFor(operatorId);
  const tenants: Record<"ended" | "running" | "unranged" | "otherReason", string> = { ended: "", running: "", unranged: "", otherReason: "" };

  const file = (tenantId: string, startsOn: string, endsOn: string) =>
    withPlatformActor(op(), (tx) =>
      tx.platformClinicFile.create({ data: { id: uuidv7(), tenantId, accountStatus: "ACTIVE", subscriptionStartsOn: new Date(`${startsOn}T00:00:00Z`), renewalOn: new Date(`${endsOn}T00:00:00Z`) } }),
    );
  const statusOf = async (tenantId: string) => prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { status: true, suspensionReason: true } });

  beforeAll(async () => {
    operatorId = await createTestUser();
    await makeOperator(operatorId);
    for (const key of Object.keys(tenants) as (keyof typeof tenants)[]) {
      tenants[key] = await createTestTenant();
      await withPlatformActor(op(), (tx) => tx.tenant.update({ where: { id: tenants[key] }, data: { timezone: "Africa/Cairo" } }));
    }
    await file(tenants.ended, "2026-01-01", "2026-11-02");
    await file(tenants.running, "2026-01-01", "2099-12-31");
    await file(tenants.otherReason, "2026-01-01", "2026-11-01");
    await setClinicSuspension(op(), tenants.otherReason, { suspended: true, reason: "billing dispute" });
  });

  afterAll(async () => {
    await deleteTestUser(operatorId);
  });

  // A commit no other spec uses, so this spec owns its deploy's report and confirmation.
  const COMMIT = `test-${randomUUID()}`;

  test("ruled 2026-11-03: until the operator confirms a deploy's report, every run reports and changes nothing", async () => {
    for (let run = 0; run < 3; run += 1) {
      const pass = await runExpiryPass(NOW, COMMIT);
      expect(pass.reportOnly).toBe(true);
      expect(pass.suspended).toBe(0);
    }
    const names = await prisma.tenant.findMany({ where: { id: { in: [tenants.ended, tenants.running, tenants.unranged] } }, select: { id: true, name: true } });
    const nameOf = (id: string) => names.find((tenant) => tenant.id === id)?.name;
    const reports = await listPassReports(op());
    const report = reports.find((row) => row.deployedCommit === COMMIT);
    expect(report?.confirmedAt).toBeNull();
    expect((report?.report as { wouldSuspend: string[] }).wouldSuspend).toContain(nameOf(tenants.ended));
    expect((report?.report as { wouldSuspend: string[] }).wouldSuspend).not.toContain(nameOf(tenants.running));
    expect((report?.report as { wouldSuspend: string[] }).wouldSuspend).not.toContain(nameOf(tenants.unranged));
    expect((await statusOf(tenants.ended)).status).toBe("ACTIVE");
  });

  test("only an active operator confirms, once, recorded with who, when and how", async () => {
    const stranger = await createTestUser();
    try {
      await expect(confirmPassReport(actorFor(stranger), COMMIT, "console")).rejects.toThrow(/active platform admin/);
    } finally {
      await deleteTestUser(stranger);
    }
    expect(await confirmPassReport(op(), COMMIT, "console")).toBe(true);
    expect(await confirmPassReport(op(), COMMIT, "cli")).toBe(false);
    const row = await withPlatformActor(op(), (tx) => tx.subscriptionPassReport.findUniqueOrThrow({ where: { deployedCommit: COMMIT } }));
    expect({ by: row.confirmedBy, via: row.confirmedVia, at: row.confirmedAt !== null }).toEqual({ by: operatorId, via: "console", at: true });
  });

  test("once confirmed, an ended range is suspended with the expiry reason; running and unranged clinics are not; a later run does nothing more", async () => {
    expect((await runExpiryPass(NOW, COMMIT)).reportOnly).toBe(false);
    expect(await statusOf(tenants.ended)).toEqual({ status: "SUSPENDED", suspensionReason: SUBSCRIPTION_EXPIRED_REASON });
    expect((await statusOf(tenants.running)).status).toBe("ACTIVE");
    expect((await statusOf(tenants.unranged)).status).toBe("ACTIVE");
    expect((await statusOf(tenants.otherReason)).suspensionReason).toBe("billing dispute");
    await runExpiryPass(NOW, COMMIT);
    expect(await statusOf(tenants.ended)).toEqual({ status: "SUSPENDED", suspensionReason: SUBSCRIPTION_EXPIRED_REASON });
  });

  test("a manual reactivation of an expired clinic is refused; a renewal reactivates it", async () => {
    expect(await setClinicSuspension(op(), tenants.ended, { suspended: false })).toMatchObject({ ok: false, code: "SUBSCRIPTION_EXPIRED" });
    expect((await renewSubscription(op(), tenants.ended, { startsOn: "2099-01-01", endsOn: "2099-12-31" }, NOW)).ok).toBe(true);
    expect(await statusOf(tenants.ended)).toEqual({ status: "ACTIVE", suspensionReason: null });
  });

  test("a renewal never lifts a suspension somebody chose for another reason", async () => {
    expect((await renewSubscription(op(), tenants.otherReason, { startsOn: "2099-01-01", endsOn: "2099-12-31" }, NOW)).ok).toBe(true);
    expect(await statusOf(tenants.otherReason)).toEqual({ status: "SUSPENDED", suspensionReason: "billing dispute" });
  });

  test("ruled 2026-11-03: a clinic with no range keeps its bot; one whose explicit start is ahead is paused until that day; an exempt test number never pauses", async () => {
    const notStarted = await createTestTenant();
    const exempt = await createTestTenant();
    const pnid = `pnid-${notStarted.slice(0, 8)}`;
    await withPlatformActor(op(), async (tx) => {
      await tx.tenant.update({ where: { id: notStarted }, data: { timezone: "Africa/Cairo" } });
      await tx.tenant.update({ where: { id: exempt }, data: { timezone: "Africa/Cairo", whatsappPhoneNumberId: pnid } });
    });
    await file(notStarted, "2026-11-10", "2027-11-09");
    process.env["SUBSCRIPTION_EXEMPT_PHONE_NUMBER_IDS"] = `other, ${pnid}`;
    const paused = async (tenantId: string) => (await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { botPaused: true } })).botPaused;
    try {
      // A new deploy: its report names the pause and makes none.
      const deploy = `test-${randomUUID()}`;
      const report = await runExpiryPass(NOW, deploy);
      expect(report.reportOnly).toBe(true);
      expect(report.wouldPause).toContain((await prisma.tenant.findUniqueOrThrow({ where: { id: notStarted }, select: { name: true } })).name);
      expect(await paused(notStarted)).toBe(false);

      // Until confirmed, nothing changes however often it runs; then the pause is made.
      expect((await runExpiryPass(NOW, deploy)).reportOnly).toBe(true);
      expect(await paused(notStarted)).toBe(false);
      expect(await confirmPassReport(op(), deploy, "cli")).toBe(true);
      await runExpiryPass(NOW, deploy);
      expect(await paused(tenants.unranged)).toBe(false);
      expect(await paused(notStarted)).toBe(true);
      expect(await paused(tenants.running)).toBe(false);
      expect(await paused(exempt)).toBe(false);
      expect(await getBookableClinic(notStarted)).toBeNull();

      await runExpiryPass(new Date("2026-11-09T22:30:00Z"), deploy);
      expect(await paused(notStarted)).toBe(false);
    } finally {
      delete process.env["SUBSCRIPTION_EXEMPT_PHONE_NUMBER_IDS"];
    }
  });
});

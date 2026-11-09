// 60dbd01: the four desk/doctor notification kinds production already holds rows of. Each is read back without error, by
// the one audience it is for: reception the consultation's start and end, the doctor the check-in and the payment.
import { randomUUID } from "node:crypto";
import type { NotificationKind } from "../../src/generated/prisma/enums.ts";
import { listNotifications, recordNotification, type NotificationCaller } from "../../src/modules/notifications/notifications.service.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const NEW_KINDS: NotificationKind[] = ["CONSULTATION_STARTED", "CONSULTATION_ENDED", "PATIENT_CHECKED_IN", "PATIENT_PAID"];

describe("the desk/doctor notification kinds from 60dbd01", () => {
  let fixture: ClinicFixture;
  const users: string[] = [];
  const callers: Record<"reception" | "doctor" | "admin", NotificationCaller> = {} as never;

  async function member(role: "RECEPTIONIST" | "ADMIN"): Promise<string> {
    const userId = await createTestUser();
    users.push(userId);
    const id = randomUUID();
    await withTenant(fixture.tenantId, actorFor(fixture.userId), (tx) => tx.membership.create({ data: injected({ id, userId, role, status: "ACTIVE" }) }));
    return id;
  }

  beforeAll(async () => {
    fixture = await seedClinic();
    const doctorMembership = await withTenant(fixture.tenantId, actorFor(fixture.userId), (tx) =>
      tx.doctor.findFirstOrThrow({ where: { id: fixture.doctorId }, select: { membershipId: true } }));
    callers.reception = { tenantId: fixture.tenantId, membershipId: await member("RECEPTIONIST"), role: "RECEPTIONIST", actor: actorFor(fixture.userId) };
    callers.admin = { tenantId: fixture.tenantId, membershipId: await member("ADMIN"), role: "ADMIN", actor: actorFor(fixture.userId) };
    callers.doctor = { tenantId: fixture.tenantId, membershipId: doctorMembership.membershipId as string, role: "DOCTOR", actor: actorFor(fixture.userId) };

  });

  afterAll(async () => {
    await teardownClinic(fixture);
    for (const id of users) await deleteTestUser(id);
  });

  // First, and before this client writes anything: production's rows were written by other code.
  test("a row of each new kind written outside this client, as production's were, is read through Prisma without error", async () => {
    const rows = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) => {
      for (const kind of NEW_KINDS) {
        await tx.$executeRawUnsafe(
          `INSERT INTO notifications (id, tenant_id, kind, actor_user_id, source, occurred_at, payload)
           VALUES ($1::uuid, $2::uuid, $3::"NotificationKind", $4::uuid, 'RECEPTION', now(), '{"patientName":"raw"}'::jsonb)`,
          randomUUID(), fixture.tenantId, kind, fixture.userId,
        );
      }
      return tx.notification.findMany({ where: { payload: { path: ["patientName"], equals: "raw" } }, select: { kind: true } });
    });
    expect(rows.map((row) => String(row.kind)).sort()).toEqual([...NEW_KINDS].sort());
  });

  test("each kind is written through recordNotification inside the caller's transaction", async () => {
    await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) => {
      for (const kind of NEW_KINDS) {
        await recordNotification(tx, fixture.userId, {
          kind,
          appointmentId: null,
          patientId: null,
          source: kind === "PATIENT_CHECKED_IN" || kind === "PATIENT_PAID" ? "RECEPTION" : "DOCTOR",
          occurredAt: new Date("2026-11-05T09:00:00Z"),
          payload: { patientName: "مريض تجريبي", toDoctorId: fixture.doctorId },
        });
      }
    });
  });

  const newKindsSeenBy = async (who: NotificationCaller): Promise<string[]> =>
    [...new Set((await listNotifications(who, 50)).map((item) => String(item.kind)).filter((kind) => (NEW_KINDS as string[]).includes(kind)))].sort();

  test("reception sees the consultation's start and end, and nothing addressed to the doctor", async () => {
    expect(await newKindsSeenBy(callers.reception)).toEqual(["CONSULTATION_ENDED", "CONSULTATION_STARTED"]);
  });

  test("the doctor sees the check-in and the payment, and nothing addressed to reception", async () => {
    expect(await newKindsSeenBy(callers.doctor)).toEqual(["PATIENT_CHECKED_IN", "PATIENT_PAID"]);
  });

  test("an admin sees none of the four: they are for the two people they are addressed to", async () => {
    expect(await newKindsSeenBy(callers.admin)).toEqual([]);
  });

  test("G3: a practising admin hears the doctor's two for their own patients, like any doctor, and not another doctor's", async () => {
    const membershipId = await member("ADMIN");
    const own = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) => {
      const doctor = await tx.doctor.create({ data: injected({ membershipId, title: "د.", specialty: "باطنة", licenseNumber: `L-${randomUUID().slice(0, 8)}` }) });
      for (const kind of ["PATIENT_CHECKED_IN", "PATIENT_PAID", "CONSULTATION_STARTED"] as const) {
        await recordNotification(tx, fixture.userId, { kind, appointmentId: null, patientId: null, source: "RECEPTION", occurredAt: new Date("2026-11-05T10:00:00Z"), payload: { patientName: "مريض المدير", toDoctorId: doctor.id } });
      }
      return doctor.id;
    });
    const practising: NotificationCaller = { tenantId: fixture.tenantId, membershipId, role: "ADMIN", actor: actorFor(fixture.userId) };
    const seen = (await listNotifications(practising, 50)).filter((item) => (NEW_KINDS as string[]).includes(String(item.kind)));
    expect(seen.map((item) => String(item.kind)).sort()).toEqual(["PATIENT_CHECKED_IN", "PATIENT_PAID"]);
    expect(seen.every((item) => (item.payload as { toDoctorId: string }).toDoctorId === own)).toBe(true);
  });
});

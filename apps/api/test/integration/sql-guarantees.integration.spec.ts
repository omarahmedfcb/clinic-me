import { randomUUID } from "node:crypto";
import { prisma } from "../../src/prisma/client.ts";
import { injected, injectedIdOnly } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, type ClinicFixture, seedClinic, teardownClinic } from "./fixtures.ts";

/**
 * Ports the Checkpoint 2 SQL guarantees -- verified by hand via psql across two sessions -- into
 * the repo: the no_double_booking exclusion constraint, the four append-only triggers, and the
 * Payment.remainingMinor generated column. These are Postgres-level guarantees, so most
 * assertions here use $executeRawUnsafe / typed Prisma calls that reach the database directly,
 * not the tenant-scoping extension's own JS-level guards (those are covered by
 * with-tenant.integration.spec.ts and the unit specs) -- the point is to prove the database
 * itself still enforces these even if application code bypassed the extension somehow.
 */
describe("SQL guarantees", () => {
  let fixture: ClinicFixture;

  beforeAll(async () => {
    fixture = await seedClinic();
  });

  afterAll(async () => {
    await teardownClinic(fixture);
    await prisma.$disconnect();
  });

  describe("no_double_booking exclusion constraint", () => {
    const start = new Date("2027-01-10T10:00:00Z");
    const end = new Date("2027-01-10T10:30:00Z");
    const overlapStart = new Date("2027-01-10T10:15:00Z");
    const overlapEnd = new Date("2027-01-10T10:45:00Z");

    afterEach(async () => {
      await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) => tx.appointment.deleteMany());
    });

    test("blocks an overlapping appointment for the same doctor", async () => {
      await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.appointment.create({
          data: injected({
            patientId: fixture.patientId,
            doctorId: fixture.doctorId,
            serviceId: fixture.serviceId,
            scheduledStart: start,
            scheduledEnd: end,
            status: "BOOKED",
            source: "RECEPTION",
            createdBy: fixture.userId,
            updatedBy: fixture.userId,
          }),
        }),
      );

      await expect(
        withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
          tx.appointment.create({
            data: injected({
              patientId: fixture.patientId,
              doctorId: fixture.doctorId,
              serviceId: fixture.serviceId,
              scheduledStart: overlapStart,
              scheduledEnd: overlapEnd,
              status: "BOOKED",
              source: "RECEPTION",
              createdBy: fixture.userId,
              updatedBy: fixture.userId,
            }),
          }),
        ),
      ).rejects.toThrow();
    });

    test("allows the same overlap with allow_overlap=true and an authorisation", async () => {
      await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.appointment.create({
          data: injected({
            patientId: fixture.patientId,
            doctorId: fixture.doctorId,
            serviceId: fixture.serviceId,
            scheduledStart: start,
            scheduledEnd: end,
            status: "BOOKED",
            source: "RECEPTION",
            createdBy: fixture.userId,
            updatedBy: fixture.userId,
          }),
        }),
      );

      const authorised = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.appointment.create({
          data: injected({
            patientId: fixture.patientId,
            doctorId: fixture.doctorId,
            serviceId: fixture.serviceId,
            scheduledStart: overlapStart,
            scheduledEnd: overlapEnd,
            status: "BOOKED",
            source: "RECEPTION",
            createdBy: fixture.userId,
            updatedBy: fixture.userId,
            allowOverlap: true,
            overlapAuthorisedByUserId: fixture.userId,
            overlapReason: "doctor authorised double-booking for urgent case",
          }),
        }),
      );
      expect(authorised.id).toBeTruthy();
    });

    test("allows an overlapping CANCELLED appointment (status is exempt)", async () => {
      await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.appointment.create({
          data: injected({
            patientId: fixture.patientId,
            doctorId: fixture.doctorId,
            serviceId: fixture.serviceId,
            scheduledStart: start,
            scheduledEnd: end,
            status: "BOOKED",
            source: "RECEPTION",
            createdBy: fixture.userId,
            updatedBy: fixture.userId,
          }),
        }),
      );

      const cancelled = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.appointment.create({
          data: injected({
            patientId: fixture.patientId,
            doctorId: fixture.doctorId,
            serviceId: fixture.serviceId,
            scheduledStart: overlapStart,
            scheduledEnd: overlapEnd,
            status: "CANCELLED",
            source: "RECEPTION",
            createdBy: fixture.userId,
            updatedBy: fixture.userId,
          }),
        }),
      );
      expect(cancelled.id).toBeTruthy();
    });
  });

  describe("append-only triggers", () => {
    test("audit_logs rejects UPDATE and DELETE", async () => {
      // Wrapped in withTenant() since D17 put RLS on audit_logs: the insert has to happen in a
      // session bound to the tenant it stamps the row with, or WITH CHECK rejects it before the
      // append-only trigger this test is actually about ever comes into play. The two guarantees
      // are orthogonal and both apply -- RLS governs which rows a session may touch, the
      // append-only trigger governs which operations exist at all.
      const row = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.auditLog.create({
          // injectedIdOnly(), not injected(): audit_logs is TENANT_POLICY "nullable"
          // (tenant-scoped-models.ts), so the extension supplies the id but never the tenantId --
          // a null tenant is a meaningful value on this table (D17/D18) and has to be chosen, not
          // guessed. Which is why the row below sets it explicitly.
          data: injectedIdOnly({
            tenantId: fixture.tenantId,
            actorUserId: fixture.userId,
            actorRole: "OWNER",
            action: "CREATE",
            entityType: "patient",
            entityId: fixture.patientId,
            ipAddress: "127.0.0.1",
            userAgent: "jest",
          }),
        }),
      );

      // Also bound: an unbound session would not see the row at all under the new policy, and
      // Prisma would report "record not found" instead of the append-only rejection this asserts.
      // The distinction matters -- a test that accepted either would stop proving the trigger.
      await expect(
        withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
          tx.auditLog.update({ where: { id: row.id }, data: { ipAddress: "10.0.0.1" } }),
        ),
      ).rejects.toThrow("append-only");
      await expect(
        withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
          tx.auditLog.delete({ where: { id: row.id } }),
        ),
      ).rejects.toThrow("append-only");
    });

    test("appointment_events rejects UPDATE and DELETE", async () => {
      const appointment = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.appointment.create({
          data: injected({
            patientId: fixture.patientId,
            doctorId: fixture.doctorId,
            serviceId: fixture.serviceId,
            scheduledStart: new Date("2027-01-11T09:00:00Z"),
            scheduledEnd: new Date("2027-01-11T09:30:00Z"),
            status: "BOOKED",
            source: "RECEPTION",
            createdBy: fixture.userId,
            updatedBy: fixture.userId,
          }),
        }),
      );

      const event = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.appointmentEvent.create({
          data: injected({
            appointmentId: appointment.id,
            eventType: "CREATED",
            actorUserId: fixture.userId,
          }),
        }),
      );

      await expect(
        withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
          tx.appointmentEvent.update({ where: { id: event.id }, data: { reason: "changed" } }),
        ),
      ).rejects.toThrow("append-only");
      await expect(
        withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) => tx.appointmentEvent.delete({ where: { id: event.id } })),
      ).rejects.toThrow("append-only");
    });

    test("visit_revisions rejects UPDATE and DELETE", async () => {
      const appointment = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.appointment.create({
          data: injected({
            patientId: fixture.patientId,
            doctorId: fixture.doctorId,
            serviceId: fixture.serviceId,
            scheduledStart: new Date("2027-01-12T09:00:00Z"),
            scheduledEnd: new Date("2027-01-12T09:30:00Z"),
            status: "BOOKED",
            source: "RECEPTION",
            createdBy: fixture.userId,
            updatedBy: fixture.userId,
          }),
        }),
      );
      const visit = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.visit.create({
          data: injected({
            patientId: fixture.patientId,
            doctorId: fixture.doctorId,
            appointmentId: appointment.id,
            status: "DRAFT",
            createdBy: fixture.userId,
          }),
        }),
      );
      const revision = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.visitRevision.create({
          data: injected({
            visitId: visit.id,
            changedFields: { diagnosis: "old -> new" },
            previousValues: { diagnosis: "old" },
            actorUserId: fixture.userId,
            reason: "correction",
          }),
        }),
      );

      await expect(
        withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
          tx.visitRevision.update({ where: { id: revision.id }, data: { reason: "edited" } }),
        ),
      ).rejects.toThrow("append-only");
      await expect(
        withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) => tx.visitRevision.delete({ where: { id: revision.id } })),
      ).rejects.toThrow("append-only");
    });

    test("payment_adjustments rejects UPDATE and DELETE", async () => {
      const payment = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.payment.create({
          data: injected({
            patientId: fixture.patientId,
            servicePriceMinor: 10000,
            amountDueMinor: 10000,
            amountPaidMinor: 0,
            method: "CASH",
            status: "UNPAID",
          }),
        }),
      );
      const adjustment = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.paymentAdjustment.create({
          data: injected({
            paymentId: payment.id,
            adjustmentType: "DISCOUNT_APPLIED",
            amountMinor: -1000,
            reason: "loyalty discount",
            actorUserId: fixture.userId,
            previousStatus: "UNPAID",
            newStatus: "PARTIAL",
          }),
        }),
      );

      await expect(
        withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
          tx.paymentAdjustment.update({ where: { id: adjustment.id }, data: { reason: "edited" } }),
        ),
      ).rejects.toThrow("append-only");
      await expect(
        withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) => tx.paymentAdjustment.delete({ where: { id: adjustment.id } })),
      ).rejects.toThrow("append-only");
    });
  });

  describe("Payment.remainingMinor generated column", () => {
    test("computes automatically, rejects direct writes, and recomputes on update", async () => {
      const payment = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.payment.create({
          data: injected({
            patientId: fixture.patientId,
            servicePriceMinor: 10000,
            amountDueMinor: 10000,
            amountPaidMinor: 6000,
            method: "CASH",
            status: "PARTIAL",
          }),
        }),
      );
      expect(payment.remainingMinor).toBe(4000);

      // Bypasses the extension's own JS-level guard on purpose, via raw SQL, to prove Postgres
      // itself independently rejects this -- not just our application-level check. Still routed
      // through withTenant(): payments is RLS-protected, so a raw query with no bound session
      // variable would be rejected by RLS before Postgres ever evaluates the generated column,
      // which would make this assert the wrong thing for the right-looking reason.
      await expect(
        withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
          tx.$executeRawUnsafe(
            `INSERT INTO payments (id, tenant_id, patient_id, service_price_minor, amount_due_minor, amount_paid_minor, remaining_minor, method, status, created_at, updated_at)
             VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 10000, 10000, 0, 9999, 'CASH', 'UNPAID', now(), now())`,
            fixture.tenantId,
            fixture.patientId,
          ),
        ),
      ).rejects.toThrow();

      await expect(
        withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
          tx.$executeRawUnsafe(`UPDATE payments SET remaining_minor = 1 WHERE id = $1::uuid`, payment.id),
        ),
      ).rejects.toThrow();

      const updated = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.payment.update({ where: { id: payment.id }, data: { amountPaidMinor: 10000 } }),
      );
      expect(updated.remainingMinor).toBe(0);
    });
  });

  /**
   * `services.dto.ts` claimed its bounds mirrored database CHECKs. Read against `pg_constraint` on
   * 2026-09-03, only `buffer_minutes` had one — `duration_minutes` and `price_minor` had none, so
   * for two of three fields a DTO was the only thing refusing a bad value while a comment said the
   * database was.
   *
   * These tests write past the DTO deliberately, because that is the whole point: the seed, direct
   * SQL and any future bulk import never see it.
   */
  describe("services value constraints", () => {
    test("rejects a negative price, which no screen would ever show as wrong", async () => {
      await expect(
        withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
          tx.service.update({ where: { id: fixture.serviceId }, data: { priceMinor: -1 } }),
        ),
      ).rejects.toThrow(/services_price_minor_non_negative/);
    });

    test("rejects a zero-length and an absurdly long duration", async () => {
      for (const durationMinutes of [0, 481]) {
        await expect(
          withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
            tx.service.update({ where: { id: fixture.serviceId }, data: { durationMinutes } }),
          ),
        ).rejects.toThrow(/services_duration_minutes_sane/);
      }
    });

    test("still accepts the values the DTO allows, so the constraint is a backstop and not a second opinion", async () => {
      const updated = await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) =>
        tx.service.update({
          where: { id: fixture.serviceId },
          data: { priceMinor: 0, durationMinutes: 480 },
        }),
      );
      expect(updated.priceMinor).toBe(0);
      expect(updated.durationMinutes).toBe(480);
    });
  });
});

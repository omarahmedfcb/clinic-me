// Ruled on #327 (2026-11-28): the release moves any appointment left ARRIVED with no visit to WAITING, once, under the system actor.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

const MIGRATION = path.resolve(__dirname, "..", "..", "prisma", "migrations", "20261128163000_arrived_without_visit_to_waiting", "migration.sql");

// Run as the migrating superuser, as the runbook migrates; the rls-ownership drill's owner cannot see past RLS, as migrations-on-real-rows notes.
const describeAsMigrator = process.env["TEST_CANNOT_CREATE_DATABASES"] === "1" ? describe.skip : describe;

describeAsMigrator("the release's move of ARRIVED rows with no visit", () => {
  let clinic: ClinicFixture;
  const ids = { lone: randomUUID(), withVisit: randomUUID(), waiting: randomUUID() };
  const arrivedAt = new Date("2026-11-20T08:50:00.000Z");

  beforeAll(async () => {
    clinic = await seedClinic();
    await withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
      for (const [index, [id, status]] of ([[ids.lone, "ARRIVED"], [ids.withVisit, "ARRIVED"], [ids.waiting, "WAITING"]] as const).entries()) {
        const start = new Date(arrivedAt.getTime() + (index + 1) * 60 * 60_000);
        await tx.appointment.create({
          data: injected({
            id, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
            scheduledStart: start, scheduledEnd: new Date(start.getTime() + 30 * 60_000), status, source: "RECEPTION", arrivedAt,
            waitingStartedAt: status === "WAITING" ? arrivedAt : null, createdBy: clinic.userId, updatedBy: clinic.userId, allowOverlap: true,
          }),
        });
      }
      await tx.visit.create({ data: injected({ id: randomUUID(), patientId: clinic.patientId, doctorId: clinic.doctorId, appointmentId: ids.withVisit, status: "DRAFT", createdBy: clinic.userId }) });
    });
  });

  afterAll(async () => {
    await teardownClinic(clinic);
    await prisma.$disconnect();
  });

  test("the seeded ARRIVED row with no visit becomes WAITING from its arrival, by the system actor, and nothing else moves", async () => {
    expect(existsSync(MIGRATION)).toBe(true);
    const c = new Client({ connectionString: process.env["TEST_DATABASE_URL"] });
    await c.connect();
    try {
      await c.query("BEGIN");
      await c.query(readFileSync(MIGRATION, "utf8"));
      const rows = (await c.query<{ id: string; status: string; waiting_started_at: Date | null; updated_by: string }>(
        "SELECT id, status, waiting_started_at, updated_by FROM appointments WHERE id = ANY($1::uuid[])", [Object.values(ids)])).rows;
      const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
      const system = (await c.query<{ id: string }>("SELECT system_actor_id() AS id")).rows[0]!.id;
      expect(byId[ids.lone]).toMatchObject({ status: "WAITING", waiting_started_at: arrivedAt, updated_by: system });
      expect(byId[ids.withVisit]).toMatchObject({ status: "ARRIVED", updated_by: clinic.userId });
      expect(byId[ids.waiting]).toMatchObject({ status: "WAITING", updated_by: clinic.userId });
      const audit = (await c.query<{ actor_user_id: string }>(
        "SELECT actor_user_id FROM audit_logs WHERE entity_id = $1 ORDER BY created_at DESC LIMIT 1", [ids.lone])).rows[0];
      expect(audit?.actor_user_id).toBe(system);
      expect((await c.query("SELECT current_setting('app.current_actor_id', true) AS actor")).rows[0].actor).toBe("");
    } finally {
      await c.query("ROLLBACK").catch(() => undefined);
      await c.end();
    }
  });
});

// 2c: a database written under a +08 session by Prisma and by SQL, then corrected by the operations script and checked:
// Prisma's values return to the instants sent, SQL's stay, receipts keep their date; the refusals hold.
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { Client, Pool } from "pg";
import { PrismaClient } from "../../src/generated/prisma/client.ts";

const API = path.resolve(__dirname, "..", "..");
const SCRIPT = path.resolve(API, "..", "..", "scripts", "ops", "timestamp-correction", "correct-timestamps.mjs");
const DB = "clinic_os_tzfix";
const H = 3_600_000;
const START = new Date("2026-11-10T08:00:00.000Z");
const PAID = new Date("2026-11-08T22:30:00.000Z");
const urlFor = (name: string) => { const u = new URL(process.env["TEST_DATABASE_URL"] ?? ""); u.pathname = `/${name}`; return u.toString(); };
const RULINGS = path.join(tmpdir(), `tzfix-rulings-${randomUUID()}.json`);

function run(mode: string, database = DB, rulings = true) {
  const args = [SCRIPT, mode, ...(rulings ? ["--rulings", RULINGS] : [])];
  const r = spawnSync(process.execPath, args, { env: { ...process.env, CORRECTION_DATABASE_URL: urlFor(database) }, encoding: "utf8" });
  return { code: r.status, out: r.stdout.trim().startsWith("{") ? JSON.parse(r.stdout) : null, err: r.stderr };
}

async function utc<T>(work: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: urlFor(DB), options: "-c TimeZone=UTC" });
  await c.connect();
  try { return await work(c); } finally { await c.end(); }
}
const at = async (sql: string, ...p: unknown[]) => utc(async (c) => ((await c.query(sql, p)).rows[0] as Record<string, unknown>));

const describeRoundTrip = process.env["TEST_CANNOT_CREATE_DATABASES"] === "1" ? describe.skip : describe;

describeRoundTrip("the one-time timestamp correction (2c)", () => {
  const ids = { user: randomUUID(), tenant: randomUUID(), membership: randomUUID(), doctor: randomUUID(), service: randomUUID(),
    prismaPatient: randomUUID(), sqlPatient: randomUUID(), appointment: randomUUID(), payment: randomUUID(), code: randomUUID() };
  let before: Record<string, Record<string, unknown>> = {};

  beforeAll(async () => {
    const admin = new Client({ connectionString: process.env["TEST_DATABASE_URL"] });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${DB}`);
    await admin.end();
    execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), "migrate", "deploy"], { cwd: API, env: { ...process.env, DATABASE_URL: urlFor(DB) }, stdio: "ignore" });
    await utc((c) => c.query(`ALTER DATABASE ${DB} SET timezone TO 'Asia/Singapore'`));

    const plus8 = new PrismaClient({ adapter: new PrismaPg(new Pool({ connectionString: urlFor(DB), max: 1 }), { disposeExternalPool: true }) });
    await plus8.user.create({ data: { id: ids.user, phoneE164: "+201099990001", passwordHash: "x", fullName: "Writer", status: "ACTIVE" } });
    await plus8.tenant.create({ data: { id: ids.tenant, name: "TZ Clinic", slug: `tz-${ids.tenant}`, phone: "+201000000000", address: "Cairo", country: "EG", locale: "ar", currency: "EGP", status: "ACTIVE", timezone: "Africa/Cairo", maxBranches: 5, maxDoctors: 5, settings: {} } });
    await plus8.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_actor_id', ${ids.user}, true), set_config('app.current_tenant_id', ${ids.tenant}, true)`;
      await tx.membership.create({ data: { id: ids.membership, tenantId: ids.tenant, userId: ids.user, role: "DOCTOR", status: "ACTIVE" } });
      await tx.doctor.create({ data: { id: ids.doctor, tenantId: ids.tenant, membershipId: ids.membership, specialty: "General", licenseNumber: "LIC-TZ", title: "Dr." } });
      await tx.service.create({ data: { id: ids.service, tenantId: ids.tenant, nameAr: "كشف", nameEn: "Consult", type: "NEW", durationMinutes: 30, priceMinor: 10000 } });
      await tx.patient.create({ data: { id: ids.prismaPatient, tenantId: ids.tenant, fullNameAr: "Prisma", phoneE164: "+201199990001", relationshipToContact: "SELF", status: "ACTIVE" } });
      await tx.$executeRaw`INSERT INTO patients (id, tenant_id, full_name_ar, phone_e164, relationship_to_contact, status, updated_at) VALUES (${ids.sqlPatient}::uuid, ${ids.tenant}::uuid, 'SQL', '+201199990002', 'SELF', 'ACTIVE', now())`;
      const branchId = (await tx.branch.findFirstOrThrow({ where: { tenantId: ids.tenant, isDefault: true }, select: { id: true } })).id;
      await tx.appointment.create({ data: { id: ids.appointment, tenantId: ids.tenant, branchId, patientId: ids.prismaPatient, doctorId: ids.doctor, serviceId: ids.service, scheduledStart: START, scheduledEnd: new Date(START.getTime() + 30 * 60_000), status: "BOOKED", source: "RECEPTION", createdBy: ids.user, updatedBy: ids.user } });
      await tx.payment.create({ data: { id: ids.payment, tenantId: ids.tenant, patientId: ids.prismaPatient, appointmentId: ids.appointment, amountMinor: 10000, method: "CASH", status: "PAID", paidAt: PAID } });
    });
    await plus8.operatorRecoveryCode.create({ data: { id: ids.code, userId: ids.user, codeHash: "x" } });
    await plus8.$disconnect();

    const userIds = await utc(async (c) => (await c.query<{ id: string }>("SELECT id::text AS id FROM users")).rows.map((r) => r.id));
    const rows = userIds.flatMap((id) => ["created_at", "updated_at"].map((column) => ({ table: "users", id, column, decision: id === ids.user ? "shift" : "keep" })));
    writeFileSync(RULINGS, JSON.stringify({ tables: { users: { created_at: "mixed", updated_at: "mixed", last_login_at: "app", totp_confirmed_at: "app" } }, rows }));

    before = {
      sqlPatient: await at("SELECT created_at FROM patients WHERE id = $1", ids.sqlPatient),
      branch: await at("SELECT created_at FROM branches WHERE tenant_id = $1 AND is_default", ids.tenant),
      receipt: await at("SELECT receipt_date::text AS d FROM payments WHERE id = $1", ids.payment),
      user: await at("SELECT created_at FROM users WHERE id = $1", ids.user),
      systemUsers: await at("SELECT string_agg(id::text || '=' || created_at::text, ',' ORDER BY id) AS v FROM users WHERE id <> $1", ids.user),
    };
  }, 240_000);

  afterAll(async () => {
    const admin = new Client({ connectionString: process.env["TEST_DATABASE_URL"] });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.end();
  });

  test("the written data really is eight hours early, as on production", async () => {
    expect(new Date(String((await at("SELECT scheduled_start FROM appointments WHERE id = $1", ids.appointment))["scheduled_start"])).getTime()).toBe(START.getTime() - 8 * H);
  });

  test("a mixed unaudited table is refused by name until it is ruled", () => {
    const r = run("measure", DB, false);
    expect(r.code).toBe(3);
    expect(r.out.refusedTables.map((t: { table: string }) => t.table)).toContain("users");
  });

  test("a row ruling that matches nothing in the data refuses the run, so the file must fit the database exactly", () => {
    const stale = path.join(tmpdir(), `tzfix-stale-${randomUUID()}.json`);
    const good = JSON.parse(readFileSync(RULINGS, "utf8"));
    writeFileSync(stale, JSON.stringify({ ...good, rows: [...good.rows, { table: "users", id: randomUUID(), column: "created_at", decision: "shift" }] }));
    const r = spawnSync(process.execPath, [SCRIPT, "measure", "--rulings", stale], { env: { ...process.env, CORRECTION_DATABASE_URL: urlFor(DB) }, encoding: "utf8" });
    expect(r.status).toBe(3);
    expect(JSON.parse(r.stdout).refusedTables.map((t: { why: string }) => t.why)).toContain("STALE_ROW_RULINGS");
  });

  test("the rulings generator proposes, from the live data, exactly what measure needs: the writer shifted, the machine identities kept", () => {
    const out = path.join(tmpdir(), `tzfix-proposed-${randomUUID()}.json`);
    const proposed = spawnSync(process.execPath, [path.join(path.dirname(SCRIPT), "propose-rulings.mjs"), "--out", out], { env: { ...process.env, CORRECTION_DATABASE_URL: urlFor(DB) }, encoding: "utf8" });
    expect(proposed.status).toBe(0);
    const file = JSON.parse(readFileSync(out, "utf8")) as { rows: { table: string; id: string; column: string; decision: string }[]; unruled: unknown[] };
    expect(file.unruled).toEqual([]);
    expect(file.rows.filter((r) => r.table === "users" && r.id === ids.user).map((r) => r.decision)).toEqual(["shift", "shift"]);
    expect(file.rows.filter((r) => r.table === "users" && r.id !== ids.user).every((r) => r.decision === "keep")).toBe(true);
    const r = spawnSync(process.execPath, [SCRIPT, "measure", "--rulings", out], { env: { ...process.env, CORRECTION_DATABASE_URL: urlFor(DB) }, encoding: "utf8" });
    expect(r.status).toBe(0);
  });

  test("a mixed column with a value no row ruling covers is refused, never guessed", () => {
    const partial = path.join(tmpdir(), `tzfix-partial-${randomUUID()}.json`);
    const good = JSON.parse(readFileSync(RULINGS, "utf8"));
    writeFileSync(partial, JSON.stringify({ ...good, rows: good.rows.filter((row: { id: string }) => row.id !== ids.user) }));
    const r = spawnSync(process.execPath, [SCRIPT, "measure", "--rulings", partial], { env: { ...process.env, CORRECTION_DATABASE_URL: urlFor(DB) }, encoding: "utf8" });
    expect(r.status).toBe(3);
    expect(JSON.parse(r.stdout).refusedTables).toEqual(expect.arrayContaining([expect.objectContaining({ table: "users", why: "MIXED_WITHOUT_ROW_RULING", missing: 1 })]));
  });

  test("two UPDATE audit rows of one transaction, at one instant, whose id order is the reverse of their chain: ordered by the chain, nothing unexplained", async () => {
    // The production pattern of the rehearsal of 2026-11-21: one transaction writes a row twice, so both audit rows carry the same
    // created_at. Here their ids, and their physical order, are made the reverse of the chain (each write's old value is the last one's new).
    const plus8 = new PrismaClient({ adapter: new PrismaPg(new Pool({ connectionString: urlFor(DB), max: 1 }), { disposeExternalPool: true }) });
    await plus8.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_actor_id', ${ids.user}, true), set_config('app.current_tenant_id', ${ids.tenant}, true)`;
      await tx.appointment.update({ where: { id: ids.appointment }, data: { bookingNotes: "first" } });
      await tx.appointment.update({ where: { id: ids.appointment }, data: { bookingNotes: "second" } });
    });
    await plus8.$disconnect();
    const pair = await utc(async (c) => (await c.query<{ id: string; created_at: string; note: string }>(
      `SELECT id::text AS id, created_at::text AS created_at, new_state->>'booking_notes' AS note FROM audit_logs
        WHERE entity_type = 'appointments' AND entity_id = $1 AND action = 'UPDATE' ORDER BY id`, [ids.appointment])).rows);
    expect(pair.map((row) => row.note)).toEqual(["first", "second"]);
    expect(pair[0]?.created_at).toBe(pair[1]?.created_at);
    const [low, high] = [randomUUID(), randomUUID()].sort();
    await utc(async (c) => {
      await c.query("SET session_replication_role = replica");
      await c.query("UPDATE audit_logs SET id = $1::uuid WHERE id = $2::uuid", [low, pair[1]!.id]);
      await c.query("UPDATE audit_logs SET id = $1::uuid WHERE id = $2::uuid", [high, pair[0]!.id]);
    });
    const r = run("measure");
    expect(r.out.unexplainedRows).toBe(0);
    expect(r.code).toBe(0);
  });

  test("measure finds the offset in the data and would apply, changing nothing", async () => {
    const r = run("measure");
    expect(r.code).toBe(0);
    expect(r.out.measured).toMatchObject({ ok: true, hours: 8 });
    expect(r.out.wouldApply).toBe(true);
    expect(await at("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name = 'timestamp_corrections'")).toEqual({ n: 1 });
    expect(await at("SELECT count(*)::int AS n FROM timestamp_corrections")).toEqual({ n: 0 });
  });

  test("apply returns Prisma's values to the instants sent, keeps SQL's, keeps the receipt's date, and records it", async () => {
    const r = run("apply");
    expect(r.code).toBe(0);
    const ts = async (sql: string, id: string) => new Date(String(Object.values(await at(sql, id))[0])).getTime();
    expect(await ts("SELECT scheduled_start FROM appointments WHERE id = $1", ids.appointment)).toBe(START.getTime());
    expect(await ts("SELECT paid_at FROM payments WHERE id = $1", ids.payment)).toBe(PAID.getTime());
    const audit = await ts("SELECT created_at FROM audit_logs WHERE entity_id = $1 AND action = 'CREATE'", ids.prismaPatient);
    expect(Math.abs((await ts("SELECT created_at FROM patients WHERE id = $1", ids.prismaPatient)) - audit)).toBeLessThan(10 * 60_000);
    expect(await at("SELECT created_at FROM patients WHERE id = $1", ids.sqlPatient)).toEqual(before["sqlPatient"]);
    expect(await at("SELECT created_at FROM branches WHERE tenant_id = $1 AND is_default", ids.tenant)).toEqual(before["branch"]);
    const userBefore = new Date(String(before["user"]?.["created_at"])).getTime();
    expect(await ts("SELECT created_at FROM users WHERE id = $1", ids.user)).toBe(userBefore + 8 * H);
    expect(await at("SELECT string_agg(id::text || '=' || created_at::text, ',' ORDER BY id) AS v FROM users WHERE id <> $1", ids.user)).toEqual(before["systemUsers"]);
    expect(await at("SELECT receipt_date::text AS d FROM payments WHERE id = $1", ids.payment)).toEqual(before["receipt"]);
    expect(r.out.receiptsThatWouldChangeDay).toBe(1);
    expect(await at("SELECT count(*) FILTER (WHERE kind = 'RUN')::int AS runs, count(*) FILTER (WHERE kind = 'SHIFTED')::int > 0 AS shifted FROM timestamp_corrections")).toEqual({ runs: 1, shifted: true });
    const bands = r.out.bandsAfter as Record<string, { shifted: number }>;
    expect(Object.values(bands).every((b) => b.shifted === 0)).toBe(true);
  });

  test("a second run refuses", () => {
    const r = run("apply");
    expect(r.code).toBe(4);
    expect(r.err).toContain("ALREADY_RAN");
  });

  test("a fresh database measures ~0 and refuses, writing nothing", async () => {
    const fresh = `${DB}_fresh`;
    const admin = new Client({ connectionString: process.env["TEST_DATABASE_URL"] });
    await admin.connect();
    try {
      await admin.query(`DROP DATABASE IF EXISTS ${fresh} WITH (FORCE)`);
      await admin.query(`CREATE DATABASE ${fresh}`);
      execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), "migrate", "deploy"], { cwd: API, env: { ...process.env, DATABASE_URL: urlFor(fresh) }, stdio: "ignore" });
      const r = run("apply", fresh);
      expect(r.code).toBe(2);
      expect(r.err).toContain("FRESH_OR_ALREADY_CORRECTED");
    } finally {
      await admin.query(`DROP DATABASE IF EXISTS ${fresh} WITH (FORCE)`);
      await admin.end();
    }
  }, 240_000);
});

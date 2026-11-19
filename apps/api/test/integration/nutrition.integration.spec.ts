// CHARTS-DESIGN §13 (R3) with §13.6: reception is refused; a row comes from the caller's visit in progress with BMI from its vitals; a
// re-save needs a reason; plan lines are snapshotted from foods this clinic can see; a private template is invisible to another doctor.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ActorContextInterceptor } from "../../src/common/actor-context.interceptor.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { NutritionController } from "../../src/modules/nutrition/nutrition.controller.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

@Module({ controllers: [NutritionController], providers: [{ provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor }] })
class NutritionTestModule {}

type Row = { visitId: string; bmi: number | null; bmiCategory: string | null; current: { waistCm: number | null; plan: { meals: Record<string, Array<{ nameAr: string; per100: { kcal: number }; quantity: number }>> } }; trail: unknown[] };
type Template = { id: string; name: string; private: boolean; mayEdit: boolean; authorName: string };
const emptyMeals = { BREAKFAST: [], SNACK_AM: [], LUNCH: [], SNACK_PM: [], DINNER: [] };
const plan = (breakfast: unknown[] = [{ foodRef: "F:GR001", quantity: 1, unit: "PORTION" }]) => ({ meals: { ...emptyMeals, BREAKFAST: breakfast }, fluids: "8 أكواب ماء", avoid: "السكريات" });

describe("charts R3: the nutrition record", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let other: ClinicFixture;
  const token: Record<"doctor" | "reception" | "second" | "eye" | "admin" | "otherClinic", string> = { doctor: "", reception: "", second: "", eye: "", admin: "", otherClinic: "" };
  let appointmentId = "";
  const inClinic = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(clinic.tenantId, actorFor(clinic.userId), fn);
  const call = async (method: string, path: string, body?: unknown, who: keyof typeof token = "doctor") => {
    const response = await fetch(`${baseUrl}${path}`, {
      method, headers: { authorization: `Bearer ${token[who]}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json().catch(() => null)) as unknown };
  };
  const base = () => `/patients/${clinic.patientId}/nutrition`;
  const save = (body: Record<string, unknown>, who: keyof typeof token = "doctor") => call("POST", base(), { appointmentId, waistCm: 104, bodyFatPct: 34.5, targetWeightKg: 80, plan: plan(), ...body }, who);
  const doctorIn = async (fixture: ClinicFixture, code: string, role: "DOCTOR" | "ADMIN" = "DOCTOR") => {
    const userId = await createTestUser();
    const membershipId = randomUUID();
    await withTenant(fixture.tenantId, actorFor(fixture.userId), async (tx) => {
      await tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) });
      const doctorId = randomUUID();
      await tx.doctor.create({ data: injected({ id: doctorId, membershipId, title: "Dr.", specialty: code, licenseNumber: `L-${randomUUID().slice(0, 8)}` }) });
      await tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId, code, position: 1 }) });
    });
    return issueAccessToken({ sub: userId, membershipId, tenantId: fixture.tenantId, role });
  };

  beforeAll(async () => {
    clinic = await seedClinic();
    other = await seedClinic();
    appointmentId = randomUUID();
    const start = new Date("2026-06-07T08:00:00Z");
    await inClinic(async (tx) => {
      await tx.appointment.create({
        data: injected({
          id: appointmentId, branchId: clinic.branchId, patientId: clinic.patientId, doctorId: clinic.doctorId, serviceId: clinic.serviceId,
          scheduledStart: start, scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "IN_CONSULTATION", source: "RECEPTION",
          arrivedAt: start, waitingStartedAt: start, consultationStartedAt: start, createdBy: clinic.userId, updatedBy: clinic.userId,
        }),
      });
      await tx.visit.create({ data: injected({ id: randomUUID(), patientId: clinic.patientId, doctorId: clinic.doctorId, appointmentId, status: "DRAFT", createdBy: clinic.userId, vitals: { weightKg: 96, heightCm: 175 } }) });
      await tx.patient.update({ where: { id: clinic.patientId }, data: { dateOfBirth: new Date("1985-02-10") } });
      await tx.doctorSpecialty.create({ data: injected({ id: randomUUID(), doctorId: clinic.doctorId, code: "NUTRITION", position: 1 }) });
    });
    token.doctor = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    token.reception = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "RECEPTIONIST" });
    token.second = await doctorIn(clinic, "NUTRITION");
    token.eye = await doctorIn(clinic, "OPHTHALMOLOGY");
    token.admin = await doctorIn(clinic, "NUTRITION", "ADMIN");
    token.otherClinic = await doctorIn(other, "NUTRITION");
    app = await NestFactory.create<NestExpressApplication>(NutritionTestModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    await teardownClinic(other);
    await prisma.$disconnect();
  });

  test("reception is refused at the route, reading and writing; a doctor of another specialty is refused by the record gate", async () => {
    // Refused at the route, by the missing permission, before the record gate is ever asked.
    expect(await call("GET", base(), undefined, "reception")).toMatchObject({ status: 403, body: { message: expect.stringContaining("Missing permission: visits.readContent") } });
    expect(await save({}, "reception")).toMatchObject({ status: 403, body: { message: expect.stringContaining("Missing permission: visits.write") } });
    expect(await call("GET", base(), undefined, "eye")).toMatchObject({ status: 403, body: { code: "RECORD_NOT_YOUR_SPECIALTY" } });
    expect((await call("GET", "/nutrition/foods", undefined, "eye")).status).toBe(403);
  });

  test("the shared list holds the founder's 184 foods, the home-style estimates flagged", async () => {
    const foods = (await call("GET", "/nutrition/foods")).body as Array<{ foodRef: string; source: string; homeStyle: boolean }>;
    expect(foods.filter((food) => food.source === "SHARED")).toHaveLength(184);
    expect(foods.find((food) => food.foodRef === "F:GR003")).toMatchObject({ homeStyle: true });
  });

  test("a row comes from the caller's visit in progress, its BMI from that visit's vitals, its plan snapshotted from the list", async () => {
    expect(await save({ appointmentId: randomUUID() })).toMatchObject({ status: 422, body: { code: "VISIT_NOT_IN_PROGRESS" } });
    const saved = await save({});
    expect(saved.status).toBe(201);
    const row = (saved.body as { rows: Row[] }).rows[0]!;
    expect(row).toMatchObject({ bmi: 31.3, bmiCategory: "OBESE_I", current: { waistCm: 104 } });
    expect(row.current.plan.meals["BREAKFAST"]![0]).toMatchObject({ nameAr: "شوفان جاف", per100: { kcal: 389 }, quantity: 1 });
  });

  test("a re-save without a reason is refused; with one it is a new entry on the same row", async () => {
    expect(await save({ waistCm: 103 })).toMatchObject({ status: 422, body: { code: "CORRECTION_REASON_REQUIRED" } });
    const corrected = await save({ waistCm: 103, reason: "إعادة القياس" });
    expect(corrected.status).toBe(201);
    expect((corrected.body as { rows: Row[] }).rows[0]!.trail).toHaveLength(2);
    await expect(inClinic((tx) => tx.$executeRaw`UPDATE nutrition_entries SET waist_cm = 50`)).rejects.toThrow();
  });

  test("every invalid part is reported at once: an out-of-range waist, a food this clinic cannot see, a zero quantity", async () => {
    const refused = await save({ waistCm: 20, reason: "x", plan: plan([{ foodRef: "F:ZZ999", quantity: 1, unit: "PORTION" }, { foodRef: "F:GR001", quantity: 0, unit: "PORTION" }]) });
    expect(refused).toMatchObject({ status: 422, body: { code: "FIELD_OUT_OF_RANGE", params: { fields: ["waistCm", "meals.BREAKFAST.1.quantity"] } } });
    const unknown = await save({ reason: "x", plan: plan([{ foodRef: "F:ZZ999", quantity: 1, unit: "PORTION" }]) });
    expect(unknown).toMatchObject({ status: 422, body: { params: { fields: ["meals.BREAKFAST.0.foodRef"] } } });
  });

  test("a clinic's own food is seen in that clinic only, and plans with it", async () => {
    const added = await call("POST", "/nutrition/foods", { category: "dishes", nameAr: "سلطة العيادة", portionAr: "طبق", portionG: 200, kcal: 40, proteinG: 2, carbsG: 6, fatG: 1, fiberG: 2 });
    expect(added.status).toBe(201);
    const own = (added.body as Array<{ foodRef: string; source: string; nameAr: string }>).find((food) => food.source === "CLINIC")!;
    expect(own.nameAr).toBe("سلطة العيادة");
    const elsewhere = (await call("GET", "/nutrition/foods", undefined, "otherClinic")).body as Array<{ source: string }>;
    expect(elsewhere.some((food) => food.source === "CLINIC")).toBe(false);
    expect((await save({ reason: "salad", plan: plan([{ foodRef: own.foodRef, quantity: 1, unit: "PORTION" }]) })).status).toBe(201);
    expect((await call("POST", "/nutrition/foods", { category: "dishes", nameAr: "x", portionAr: "طبق", portionG: 100, kcal: 40, proteinG: 60, carbsG: 50, fatG: 1, fiberG: 0 })))
      .toMatchObject({ status: 422, body: { params: { fields: ["fatG"] } } });
  });

  test("a private template is invisible to another doctor, even by id; another doctor's edit of a shared one is their own new template, the original unchanged", async () => {
    const mine = (await call("POST", "/nutrition/templates", { name: "رجيم خاص", private: true, plan: plan() })).body as Template;
    const shared = (await call("POST", "/nutrition/templates", { name: "رجيم 1500", private: false, plan: plan() })).body as Template;
    const seenBySecond = (await call("GET", "/nutrition/templates", undefined, "second")).body as Template[];
    expect(seenBySecond.map((template) => template.name)).toEqual(["رجيم 1500"]);
    expect(seenBySecond[0]).toMatchObject({ mayEdit: false });
    expect((await call("PATCH", `/nutrition/templates/${mine.id}`, { name: "x", private: false, plan: plan() }, "second")).status).toBe(404);
    // A second doctor's edit of a shared template is a new template under their name; the original is untouched (review, 2026-11-19).
    const before = await inClinic((tx) => tx.dietTemplate.findUniqueOrThrow({ where: { id: shared.id } }));
    const copy = await call("PATCH", `/nutrition/templates/${shared.id}`, { name: "نسخة من رجيم 1500", private: false, plan: plan([{ foodRef: "F:GR002", quantity: 2, unit: "PORTION" }]) }, "second");
    expect(copy).toMatchObject({ status: 200, body: { name: "نسخة من رجيم 1500", mine: true, mayEdit: true } });
    expect((copy.body as Template).id).not.toBe(shared.id);
    const after = await inClinic((tx) => tx.dietTemplate.findUniqueOrThrow({ where: { id: shared.id } }));
    expect(after).toEqual(before);
    expect(await call("POST", `/nutrition/templates/${shared.id}/archive`, undefined, "second")).toMatchObject({ status: 403, body: { code: "DIET_TEMPLATE_NOT_YOURS" } });
    expect(await call("PATCH", `/nutrition/templates/${shared.id}`, { name: "رجيم 1400", private: false, plan: plan() }, "admin")).toMatchObject({ status: 200, body: { name: "رجيم 1400" } });
    expect((await call("GET", "/nutrition/templates")).body as Template[]).toEqual(expect.arrayContaining([expect.objectContaining({ id: mine.id, private: true, mayEdit: true })]));
    expect((await call("POST", `/nutrition/templates/${shared.id}/archive`)).status).toBe(201);
    expect(((await call("GET", "/nutrition/templates", undefined, "second")).body as Template[]).map((template) => template.name)).toEqual(["نسخة من رجيم 1500"]);
  });
});

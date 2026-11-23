// HOME-DESIGN §8 (the #317 preview, 2026-11-22): the doctor's pending-approvals card reads the pending bookings and the open transfers.
// A practising owner and a practising admin get both, each about their own doctor record only, and may decide one addressed to them.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "../../src/app.module.ts";
import { refusingValidationPipe } from "../../src/common/validation-pipe.ts";
import type { MembershipRole } from "../../src/generated/prisma/enums.ts";
import { issueAccessToken } from "../../src/modules/auth/jwt.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import { generateFixturePhone } from "../fixture-phone.ts";
import { actorFor, createTestUser, deleteTestUser, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

describe("the pending-approvals card, for every holder of a doctor record", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let clinic: ClinicFixture;
  let storageRoot = "";
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  const doctorOf: Record<string, string> = {};
  const transferTo: Record<string, string> = {};
  let colleaguesTransfer = "";
  const as = <T>(work: (tx: TransactionClient) => Promise<T>) => withTenant(clinic.tenantId, actorFor(clinic.userId), work);

  const call = async (who: string, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${tokens[who]}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> };
  };
  async function member(key: string, role: MembershipRole, practises: boolean): Promise<void> {
    const userId = await createTestUser();
    users.push(userId);
    const membershipId = randomUUID();
    await as(async (tx) => {
      await tx.membership.create({ data: injected({ id: membershipId, userId, role, status: "ACTIVE" }) });
      if (!practises) return;
      doctorOf[key] = randomUUID();
      await tx.doctor.create({ data: injected({ id: doctorOf[key], membershipId, specialty: "General", licenseNumber: `L-${doctorOf[key]!.slice(0, 8)}`, title: "Dr." }) });
    });
    tokens[key] = await issueAccessToken({ sub: userId, membershipId, tenantId: clinic.tenantId, role });
  }
  const appointment = async (doctorId: string, pending: boolean) => {
    const id = randomUUID();
    const patientId = randomUUID();
    const start = new Date(Date.now() + 3 * 86_400_000);
    await as(async (tx) => {
      await tx.patient.create({ data: injected({ id: patientId, fullNameAr: "Pending Patient", phoneE164: generateFixturePhone("+2011"), relationshipToContact: "SELF", status: "ACTIVE" }) });
      await tx.appointment.create({ data: injected({ id, branchId: clinic.branchId, patientId, doctorId, serviceId: clinic.serviceId, scheduledStart: start,
        scheduledEnd: new Date(start.getTime() + 20 * 60_000), status: "BOOKED", source: "RECEPTION", pendingApprovalSince: pending ? new Date() : null,
        createdBy: clinic.userId, updatedBy: clinic.userId, allowOverlap: true }) });
    });
    return { id, patientId };
  };
  const transfer = async (fromDoctorId: string, toDoctorId: string) => {
    const { id: appointmentId, patientId } = await appointment(fromDoctorId, false);
    const id = randomUUID();
    await as((tx) => tx.patientTransfer.create({ data: injected({ id, patientId, fromDoctorId, toDoctorId, appointmentId, initiatedByMembershipId: clinic.membershipId }) }));
    return id;
  };

  beforeAll(async () => {
    storageRoot = mkdtempSync(join(tmpdir(), "pending-approvals-"));
    process.env["ATTACHMENTS_STORAGE_ROOT"] = storageRoot;
    clinic = await seedClinic();
    await member("owner", "OWNER", true);
    await member("admin", "ADMIN", true);
    await member("plainOwner", "OWNER", false);
    tokens["doctor"] = await issueAccessToken({ sub: clinic.userId, membershipId: clinic.membershipId, tenantId: clinic.tenantId, role: "DOCTOR" });
    doctorOf["doctor"] = clinic.doctorId;
    for (const who of ["owner", "admin", "doctor"]) {
      await appointment(doctorOf[who]!, true);
      transferTo[who] = await transfer(who === "doctor" ? doctorOf["owner"]! : clinic.doctorId, doctorOf[who]!);
    }
    colleaguesTransfer = await transfer(doctorOf["admin"]!, clinic.doctorId);
    app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
    app.useGlobalPipes(refusingValidationPipe());
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await teardownClinic(clinic);
    for (const userId of users) await deleteTestUser(userId);
    rmSync(storageRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  test.each(["owner", "admin", "doctor"])("a practising %s reads their own pending bookings and the transfers addressed to them", async (who) => {
    const bookings = await call(who, "GET", "/appointments-pending-approval");
    expect(bookings.status).toBe(200);
    expect((bookings.body["bookings"] as unknown[]).length).toBe(1);
    const transfers = await call(who, "GET", "/transfers?openOnly=true");
    expect(transfers.status).toBe(200);
    const incoming = (transfers.body["transfers"] as { id: string; toDoctorId: string }[]).filter((row) => row.toDoctorId === doctorOf[who]);
    expect(incoming.map((row) => row.id)).toContain(transferTo[who]);
  });

  test("a practising owner reads only transfers their own record is party to, never two colleagues' hand-off", async () => {
    const seen = ((await call("owner", "GET", "/transfers?openOnly=true")).body["transfers"] as { id: string }[]).map((row) => row.id);
    expect(seen.sort()).toEqual([transferTo["owner"], transferTo["doctor"]].sort());
    expect(seen).not.toContain(colleaguesTransfer);
  });

  test("a practising owner and admin accept the transfer addressed to them, and another doctor's reads as missing", async () => {
    expect(await call("owner", "PATCH", `/transfers/${colleaguesTransfer}/accept`, {})).toMatchObject({ status: 404 });
    for (const who of ["owner", "admin"]) {
      expect(await call(who, "PATCH", `/transfers/${transferTo[who]}/accept`, {})).toMatchObject({ status: 200, body: { status: "ACCEPTED" } });
    }
  });

  test("a practising owner raises a transfer only for their own patient; a colleague's appointment reads as missing", async () => {
    const colleagues = await appointment(clinic.doctorId, false);
    expect(await call("owner", "POST", "/transfers", { appointmentId: colleagues.id, toDoctorId: doctorOf["admin"] }))
      .toMatchObject({ status: 404, body: { params: { resource: "appointment" } } });
    const own = await appointment(doctorOf["owner"]!, false);
    expect(await call("owner", "POST", "/transfers", { appointmentId: own.id, toDoctorId: doctorOf["admin"] })).toMatchObject({ status: 201 });
  });

  test("an owner with no doctor record still reads no transfers and decides none", async () => {
    expect((await call("plainOwner", "GET", "/transfers?openOnly=true")).status).toBe(403);
    expect((await call("plainOwner", "PATCH", `/transfers/${colleaguesTransfer}/accept`, {})).status).toBe(403);
    expect(((await call("plainOwner", "GET", "/appointments-pending-approval")).body["bookings"] as unknown[]).length).toBe(0);
  });
});

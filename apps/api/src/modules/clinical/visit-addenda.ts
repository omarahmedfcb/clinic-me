// Ruled 2026-11-26: addenda to a completed visit, under the same read rule as the visit itself; any doctor who may read it may add one.
// Append-only: the app holds SELECT and INSERT on the table, and a trigger refuses a visit not yet completed.
import { uuidv7 } from "uuidv7";
import type { RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type TransactionClient } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { isPresentWithDoctor, resolveAccess } from "./clinical.access.ts";
import { visitScope } from "./visit-scope.ts";

export interface AddendumView { id: string; body: string; authorName: string; createdAt: string }
type Refusal = { code: "NOT_FOUND" | "NOT_PRESENT" | "NOT_A_DOCTOR" | "NOT_COMPLETED"; params: RefusalParams };
type Result<T> = { ok: true; value: T } | { ok: false; refusal: Refusal };

async function readable(tx: TransactionClient, caller: CallerContext, appointmentId: string, visitId: string, now: Date) {
  const resolved = await resolveAccess(tx, caller, appointmentId, now);
  if (!resolved.ok) return { ok: false as const, refusal: { code: "NOT_FOUND" as const, params: { resource: "appointment" as const } } };
  const { access } = resolved;
  const currentlyMine = !access.isAnotherDoctorsPatient && access.callerDoctorId !== null && (await isPresentWithDoctor(tx, access.patientId, access.callerDoctorId));
  if (!access.mayReadFullHistory && !currentlyMine) return { ok: false as const, refusal: { code: "NOT_PRESENT" as const, params: {} } };
  const visit = await tx.visit.findFirst({ where: { id: visitId, appointmentId, ...visitScope(caller) }, select: { id: true, status: true } });
  if (visit === null) return { ok: false as const, refusal: { code: "NOT_FOUND" as const, params: { resource: "visit" as const } } };
  return { ok: true as const, visit, callerDoctorId: access.callerDoctorId };
}

async function list(tx: TransactionClient, visitId: string): Promise<AddendumView[]> {
  const rows = await tx.visitAddendum.findMany({ where: { visitId }, orderBy: { createdAt: "asc" },
    select: { id: true, body: true, createdAt: true, author: { select: { fullName: true } } } });
  return rows.map((row) => ({ id: row.id, body: row.body, authorName: row.author.fullName, createdAt: row.createdAt.toISOString() }));
}

export async function listAddenda(caller: CallerContext, appointmentId: string, visitId: string, now: Date): Promise<Result<AddendumView[]>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const opened = await readable(tx, caller, appointmentId, visitId, now);
    return opened.ok ? { ok: true as const, value: await list(tx, visitId) } : opened;
  });
}

export async function addAddendum(caller: CallerContext, appointmentId: string, visitId: string, body: string, now: Date): Promise<Result<AddendumView[]>> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const opened = await readable(tx, caller, appointmentId, visitId, now);
    if (!opened.ok) return opened;
    if (opened.callerDoctorId === null) return { ok: false as const, refusal: { code: "NOT_A_DOCTOR" as const, params: {} } };
    if (opened.visit.status !== "COMPLETED") return { ok: false as const, refusal: { code: "NOT_COMPLETED" as const, params: {} } };
    await tx.visitAddendum.create({ data: injected({ id: uuidv7(), visitId, authorUserId: caller.actor.userId, body: body.trim() }) });
    return { ok: true as const, value: await list(tx, visitId) };
  });
}

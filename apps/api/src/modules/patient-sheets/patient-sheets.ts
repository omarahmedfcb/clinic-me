// CHARTS-DESIGN §17: a sheet is sent from inside a visit. Its content is built here from the reader the screen prints from, stored whole
// with its PATIENT_SHEET intent, and reported as queued or held (no approved template, no WhatsApp connection) in the response.
import { uuidv7 } from "uuidv7";
import { todayInClinic } from "../../common/clinic-time.ts";
import type { RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { getDentalPlan } from "../clinical/dental-plan.ts";
import { visitScope } from "../clinical/visit-scope.ts";
import { getPregnancyRecord } from "../obstetrics/pregnancy-record.ts";
import { getEyeRecord } from "../ophthalmology/eye-record.ts";
import { getNutritionRecord } from "../nutrition/nutrition-record.ts";
import { getHearingRecord } from "../ent/hearing-record.ts";
import { getVaccinationRecord } from "../vaccinations/vaccinations.ts";
import { heldTemplateName } from "../whatsapp/held-templates.ts";
import { hasWhatsAppConsent, whatsAppConnected } from "../whatsapp/outbound-messages.ts";
import { isEmptySheet, type SheetKind } from "./sheet-kinds.ts";

export const SHEET_HOLD_DAYS = 7;
const DAY_MS = 24 * 60 * 60_000;

export type SendState = "QUEUED" | "HELD_TEMPLATE" | "HELD_NO_CONNECTION";
export type SheetRefusal = { code: string; params: RefusalParams };
export type SheetResult<T> = { ok: true; value: T } | { ok: false; refusal: SheetRefusal };

export interface SheetSendView { id: string; kind: SheetKind; sentAt: string; status: string; state: SendState | "SENT" | "FAILED" | "EXPIRED" }

async function buildContent(caller: CallerContext, kind: SheetKind, patientId: string, appointmentId: string, visitId: string, now: Date)
  : Promise<SheetResult<Record<string, unknown>>> {
  switch (kind) {
    case "VACCINATIONS": {
      const read = await getVaccinationRecord(caller, patientId, now);
      if (!read.ok) return read;
      return isEmptySheet({ kind, rows: read.value.rows }) ? empty() : { ok: true, value: { record: read.value } };
    }
    case "ANTENATAL": {
      const read = await getPregnancyRecord(caller, patientId, appointmentId, now);
      if (!read.ok) return read;
      return isEmptySheet({ kind, episodes: read.value.episodes }) ? empty() : { ok: true, value: { record: read.value } };
    }
    case "SPECTACLES": {
      const read = await getEyeRecord(caller, patientId, appointmentId, now);
      if (!read.ok) return read;
      return isEmptySheet({ kind, rows: read.value.rows }) ? empty() : { ok: true, value: { record: read.value } };
    }
    case "HEARING": {
      const read = await getHearingRecord(caller, patientId, appointmentId, now);
      if (!read.ok) return read;
      const row = read.value.rows.find((candidate) => candidate.visitId === visitId) ?? read.value.rows[0] ?? null;
      return isEmptySheet({ kind, audiogram: row?.current.audiogram ?? null }) ? empty() : { ok: true, value: { row } };
    }
    case "DIET_PLAN": {
      const read = await getNutritionRecord(caller, patientId, appointmentId, now);
      if (!read.ok) return read;
      const row = read.value.rows.find((candidate) => candidate.visitId === visitId) ?? read.value.rows[0] ?? null;
      return isEmptySheet({ kind, plan: row?.current.plan ?? null }) ? empty() : { ok: true, value: { row, ageYears: read.value.ageYears } };
    }
    case "TREATMENT_PLAN": {
      const read = await getDentalPlan(caller, appointmentId, visitId, now);
      if (!read.ok) return read;
      return isEmptySheet({ kind, items: read.value }) ? empty() : { ok: true, value: { items: read.value } };
    }
  }
}

const empty = (): { ok: false; refusal: SheetRefusal } => ({ ok: false, refusal: { code: "SHEET_EMPTY", params: {} } });
const notFound = (): { ok: false; refusal: SheetRefusal } => ({ ok: false, refusal: { code: "NOT_FOUND", params: { resource: "visit" } } });

export async function sendSheet(caller: CallerContext, appointmentId: string, kind: SheetKind, now: Date)
  : Promise<SheetResult<{ id: string; state: SendState }>> {
  const visit = await withTenant(caller.tenantId, caller.actor, async (tx) => {
    const found = await tx.visit.findFirst({
      where: { appointmentId, ...visitScope(caller) },
      select: { id: true, doctorId: true, patient: { select: { id: true, fileNumber: true, fullNameAr: true, fullNameEn: true, nameSearchLatin: true, dateOfBirth: true, gender: true, phoneE164: true } } },
    });
    if (found === null) return null;
    return { ...found, consent: await hasWhatsAppConsent(tx, found.patient.id) };
  });
  if (visit === null) return notFound();
  if (!visit.consent) return { ok: false, refusal: { code: "SHEET_SEND_NO_CONSENT", params: {} } };

  const built = await buildContent(caller, kind, visit.patient.id, appointmentId, visit.id, now);
  if (!built.ok) return built;

  const id = uuidv7();
  await withTenant(caller.tenantId, caller.actor, async (tx) => {
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { timezone: true } });
    const { patient } = visit;
    const content = {
      ...built.value,
      printedOn: todayInClinic(tenant.timezone, now),
      patient: { ...patient, patientId: patient.id, dateOfBirth: patient.dateOfBirth?.toISOString().slice(0, 10) ?? null },
    };
    const intentId = uuidv7();
    await tx.outboundMessageIntent.create({
      data: injected({ id: intentId, appointmentId, kind: "PATIENT_SHEET", dedupeKey: `sheet:${id}`, nextAttemptAt: now, expiresAt: new Date(now.getTime() + SHEET_HOLD_DAYS * DAY_MS) }),
    });
    await tx.patientSheetSend.create({
      data: injected({ id, patientId: patient.id, visitId: visit.id, doctorId: visit.doctorId, intentId, kind, content: JSON.parse(JSON.stringify(content)), sentByUserId: caller.actor.userId }),
    });
  });
  return { ok: true, value: { id, state: await holdState(caller.tenantId) } };
}

async function holdState(tenantId: string): Promise<SendState> {
  if (heldTemplateName("PATIENT_SHEET") === null) return "HELD_TEMPLATE";
  return (await whatsAppConnected(tenantId)) ? "QUEUED" : "HELD_NO_CONNECTION";
}

export async function listSheetSends(caller: CallerContext, appointmentId: string): Promise<SheetResult<SheetSendView[]>> {
  const rows = await withTenant(caller.tenantId, caller.actor, async (tx) => {
    const visit = await tx.visit.findFirst({ where: { appointmentId, ...visitScope(caller) }, select: { id: true } });
    if (visit === null) return null;
    return tx.patientSheetSend.findMany({
      where: { visitId: visit.id }, orderBy: { createdAt: "desc" },
      select: { id: true, kind: true, createdAt: true, intent: { select: { status: true, skippedReason: true } } },
    });
  });
  if (rows === null) return notFound();
  const held = await holdState(caller.tenantId);
  return {
    ok: true,
    value: rows.map((row) => ({
      id: row.id, kind: row.kind as SheetKind, sentAt: row.createdAt.toISOString(), status: row.intent.status,
      state: row.intent.status === "SENT" ? "SENT" : row.intent.status === "FAILED" ? "FAILED" : row.intent.status === "SKIPPED" ? "EXPIRED" : held,
    })),
  };
}

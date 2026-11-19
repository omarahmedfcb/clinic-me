// WhatsApp consent at the desk (ruled 2026-11-18): no OTP; a ticked box records DESK_VERBAL with the staff member and the clinic time,
// the patient's file shows and revokes it with a reason, and a patient's «إيقاف» on WhatsApp revokes it as WHATSAPP_STOP.
import { uuidv7 } from "uuidv7";
import { formatInClinicTime } from "../../common/clinic-time.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type ActorContext, type TransactionClient } from "../../prisma/with-tenant.ts";
type CallerContext = { tenantId: string; actor: ActorContext };

export type ConsentSource = "WHATSAPP_CHAT" | "DESK_VERBAL" | "DESK_REVOKED" | "WHATSAPP_STOP";
export interface WhatsAppConsentView {
  state: "GRANTED" | "WITHDRAWN" | "NONE";
  source: ConsentSource | null; recordedBy: string | null; recordedAt: string | null; clinicTime: string | null; reason: string | null; phoneE164: string;
}

const latestOf = (tx: TransactionClient, patientId: string) => tx.consent.findFirst({
  where: { patientId, purpose: "WHATSAPP_COMMS" }, orderBy: [{ grantedAt: "desc" }, { createdAt: "desc" }],
  select: { granted: true, withdrawnAt: true, source: true, reason: true, grantedAt: true, evidence: true, capturedByUser: { select: { fullName: true } } },
});
const isGranted = (row: { granted: boolean; withdrawnAt: Date | null } | null) => row !== null && row.granted && row.withdrawnAt === null;

async function write(tx: TransactionClient, input: { patientId: string; userId: string; granted: boolean; source: ConsentSource; reason?: string; now: Date; evidence: Record<string, unknown> }) {
  const tenant = await tx.tenant.findFirstOrThrow({ select: { timezone: true } });
  await tx.consent.create({
    data: injected({
      id: uuidv7(), patientId: input.patientId, purpose: "WHATSAPP_COMMS", granted: input.granted, grantedAt: input.now,
      withdrawnAt: input.granted ? null : input.now, capturedByUserId: input.userId, source: input.source, reason: input.reason ?? null,
      evidence: { ...input.evidence, recordedAt: input.now.toISOString(), clinicTime: formatInClinicTime(input.now, tenant.timezone) },
    }),
  });
}

export async function recordDeskConsent(caller: CallerContext, patientId: string, now: Date): Promise<boolean> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const patient = await tx.patient.findFirst({ where: { id: patientId }, select: { phoneE164: true } });
    if (patient === null) return false;
    if (isGranted(await latestOf(tx, patientId))) return true;
    await write(tx, { patientId, userId: caller.actor.userId, granted: true, source: "DESK_VERBAL", now, evidence: { channel: "desk", phoneE164: patient.phoneE164 } });
    return true;
  });
}

export type RevokeResult = { ok: true; consent: WhatsAppConsentView } | { ok: false; code: "NOT_FOUND" | "WHATSAPP_CONSENT_NOT_GIVEN" };

export async function revokeDeskConsent(caller: CallerContext, patientId: string, reason: string, now: Date): Promise<RevokeResult> {
  const done = await withTenant(caller.tenantId, caller.actor, async (tx) => {
    const patient = await tx.patient.findFirst({ where: { id: patientId }, select: { id: true } });
    if (patient === null) return "NOT_FOUND" as const;
    if (!isGranted(await latestOf(tx, patientId))) return "WHATSAPP_CONSENT_NOT_GIVEN" as const;
    await write(tx, { patientId, userId: caller.actor.userId, granted: false, source: "DESK_REVOKED", reason: reason.trim(), now, evidence: { channel: "desk" } });
    return null;
  });
  if (done !== null) return { ok: false, code: done };
  return { ok: true, consent: (await readWhatsAppConsent(caller, patientId))! };
}

export async function readWhatsAppConsent(caller: CallerContext, patientId: string): Promise<WhatsAppConsentView | null> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const patient = await tx.patient.findFirst({ where: { id: patientId }, select: { phoneE164: true } });
    if (patient === null) return null;
    const row = await latestOf(tx, patientId);
    if (row === null) return { state: "NONE", source: null, recordedBy: null, recordedAt: null, clinicTime: null, reason: null, phoneE164: patient.phoneE164 };
    const evidence = (row.evidence ?? {}) as Record<string, unknown>;
    return {
      state: isGranted(row) ? "GRANTED" : "WITHDRAWN", source: row.source as ConsentSource, recordedBy: row.capturedByUser.fullName,
      recordedAt: row.grantedAt.toISOString(), clinicTime: typeof evidence["clinicTime"] === "string" ? evidence["clinicTime"] : null,
      reason: row.reason, phoneE164: patient.phoneE164,
    };
  });
}


export async function revokeByStop(tenantId: string, actor: ActorContext, phoneE164: string, externalMessageId: string, now: Date): Promise<number> {
  return withTenant(tenantId, actor, async (tx) => {
    const patients = await tx.patient.findMany({ where: { phoneE164 }, select: { id: true } });
    let revoked = 0;
    for (const patient of patients) {
      if (!isGranted(await latestOf(tx, patient.id))) continue;
      await write(tx, { patientId: patient.id, userId: actor.userId, granted: false, source: "WHATSAPP_STOP", now, evidence: { channel: "whatsapp", externalMessageId } });
      revoked += 1;
    }
    return revoked;
  });
}

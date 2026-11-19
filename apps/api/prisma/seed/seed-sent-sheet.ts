// SEED DATA: the eye story's patient gives WhatsApp consent and is sent last year's spectacle prescription through the real sendSheet,
// marked delivered under a fixed review-only link, so a preview can open /s/<token> (CHARTS-DESIGN §17). Not a real message or token.
import { uuidv7 } from "uuidv7";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withTenant } from "../../src/prisma/with-tenant.ts";
import { sendSheet } from "../../src/modules/patient-sheets/patient-sheets.ts";
import { DOCUMENT_LINK_TTL_DAYS, hashDocumentToken } from "../../src/modules/visit-documents/visit-document-links.ts";

export const REVIEW_SHEET_TOKEN = "SEEDDATA_review_build_only_spectacle_link_1";

export async function seedSentSheet(
  tenantId: string, story: { patientId: string; appointmentId: string; doctorUserId: string; doctorMembershipId: string }, actor: ActorContext, referenceDate: Date,
): Promise<void> {
  const doctor: ActorContext = { ...actor, userId: story.doctorUserId };
  await withTenant(tenantId, doctor, (tx) => tx.consent.create({
    data: injected({
      id: uuidv7(), patientId: story.patientId, purpose: "WHATSAPP_COMMS", granted: true, grantedAt: referenceDate, withdrawnAt: null,
      capturedByUserId: story.doctorUserId, source: "DESK_VERBAL", evidence: { channel: "whatsapp", recordedAt: referenceDate.toISOString(), seed: true },
    }),
  }));
  const sent = await sendSheet({ tenantId, actor: doctor, role: "DOCTOR", membershipId: story.doctorMembershipId }, story.appointmentId, "SPECTACLES", referenceDate);
  if (!sent.ok) throw new Error(`seedSentSheet: the spectacle prescription was refused (${sent.refusal.code}).`);
  await withTenant(tenantId, doctor, async (tx) => {
    const row = await tx.patientSheetSend.findUniqueOrThrow({ where: { id: sent.value.id }, select: { intentId: true, visitId: true } });
    await tx.outboundMessageIntent.update({ where: { id: row.intentId }, data: { status: "SENT", sentAt: referenceDate, attempts: 1 } });
    await tx.visitDocumentLink.create({
      data: injected({
        id: uuidv7(), visitId: row.visitId, intentId: row.intentId, sheetSendId: sent.value.id, tokenHash: hashDocumentToken(REVIEW_SHEET_TOKEN),
        expiresAt: new Date(referenceDate.getTime() + DOCUMENT_LINK_TTL_DAYS * 24 * 60 * 60_000),
      }),
    });
  });
}

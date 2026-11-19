// A patient's «إيقاف»: consent is withdrawn for every patient on the number (WHATSAPP_STOP), and one reply, logged, says so. The reply
// is free-form inside the window the patient's own message just opened; it is the last message the clinic sends them.
import { revokeByStop } from "../patients/whatsapp-consent.ts";
import { botActorContext, recordOutboundMessage } from "./whatsapp-conversation.ts";
import { noteSendFailure } from "./whatsapp-connections.ts";
import { sendWhatsAppText } from "./whatsapp-graph-client.ts";
import type { InboundWhatsAppMessage } from "./whatsapp-orchestrator.ts";

export const STOP_REPLY = "تم إيقاف رسائل العيادة على واتساب. يمكنك طلب إعادة تفعيلها من الاستقبال في زيارتك القادمة.";

export async function stopMessages(tenant: InboundWhatsAppMessage["tenant"], input: InboundWhatsAppMessage, conversationId: string, contactId: string): Promise<void> {
  await revokeByStop(tenant.id, botActorContext(tenant.bot), input.phoneE164, input.externalMessageId, input.occurredAt);
  try {
    const sent = await sendWhatsAppText(tenant.phoneNumberId, input.waId, STOP_REPLY, tenant.accessToken);
    await recordOutboundMessage(tenant.id, tenant.bot, { conversationId, contactId, externalMessageId: sent.externalMessageId, text: STOP_REPLY, now: new Date() });
  } catch (error) {
    console.error("WhatsApp: the stop confirmation could not be sent", error);
    await noteSendFailure(tenant.id, error);
  }
}

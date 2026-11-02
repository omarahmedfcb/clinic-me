// Step 8 B (BRANCHES-DESIGN §9 B): the operator enables WhatsApp; switching it off ends the clinic's connection (the trigger
// does that in the same statement) and, in the same transaction, tells the clinic's admins in-system (ruling D).
import { uuidv7 } from "uuidv7";
import { withPlatformActor, type ActorContext } from "../../prisma/with-tenant.ts";
import type { ClinicResult } from "./platform-clinics.ts";

const disabledNotice = (reason: string): string =>
  `أوقف مشغّل المنصة واتساب لهذه العيادة: فُصل رقم واتساب وأُلغيت بيانات اعتماد الروبوت.\nالسبب: ${reason}`;

export async function setWhatsAppEnabled(actor: ActorContext, tenantId: string, input: { enabled: boolean; reason: string }): Promise<ClinicResult<{ enabled: boolean }>> {
  const reason = input.reason.trim();
  if (reason === "") return { ok: false, code: "REASON_REQUIRED", params: {} };
  return withPlatformActor<ClinicResult<{ enabled: boolean }>>(actor, async (tx) => {
    const tenant = await tx.tenant.findFirst({ where: { id: tenantId }, select: { whatsappEnabled: true } });
    if (tenant === null) return { ok: false, code: "NOT_FOUND", params: { resource: "clinic" } };
    if (tenant.whatsappEnabled === input.enabled) {
      return { ok: false, code: "ALREADY_IN_THAT_STATE", params: { status: input.enabled ? "ENABLED" : "DISABLED" } };
    }
    await tx.tenant.update({ where: { id: tenantId }, data: { whatsappEnabled: input.enabled } });
    if (!input.enabled) {
      const id = uuidv7();
      await tx.operatorMessage.create({ data: { id, senderId: actor.userId, audience: "ONE_CLINIC", targetTenantId: tenantId, body: disabledNotice(reason) } });
      await tx.$queryRaw`SELECT * FROM deliver_operator_message(${id}::uuid)`;
    }
    return { ok: true, value: { enabled: input.enabled } };
  });
}

// Operator messages (BRANCHES-DESIGN §9 D, step 6.4): to one clinic's admins or every active clinic's, in-system only.
// One transaction: the vendor's record, then deliver_operator_message() writes one copy per admin. No tenant is bound here.
import { uuidv7 } from "uuidv7";
import type { RefusalParams } from "../../common/refusals.ts";
import { withPlatformActor, type ActorContext } from "../../prisma/with-tenant.ts";

export type SendResult =
  | { ok: true; value: { id: string; batchId: string; clinics: number; recipients: number } }
  | { ok: false; code: "NOT_FOUND"; params: RefusalParams };

export interface SentMessage {
  id: string;
  audience: string;
  targetTenantId: string | null;
  targetClinicName: string | null;
  body: string;
  senderName: string;
  createdAt: Date;
  clinics: number;
  recipients: number;
  reads: number;
}

export async function sendOperatorMessage(actor: ActorContext, input: { body: string; tenantId?: string }): Promise<SendResult> {
  const id = uuidv7();
  const batchId = uuidv7();
  return withPlatformActor<SendResult>(actor, async (tx) => {
    if (input.tenantId !== undefined && (await tx.tenant.count({ where: { id: input.tenantId } })) === 0) {
      return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "clinic" as const } };
    }
    await tx.operatorMessage.create({
      data: { id, batchId, senderId: actor.userId, audience: input.tenantId === undefined ? "ALL_CLINICS" : "ONE_CLINIC", targetTenantId: input.tenantId ?? null, body: input.body.trim() },
    });
    const [delivered] = await tx.$queryRaw<{ clinics: number; recipients: number }[]>`SELECT * FROM deliver_operator_message(${id}::uuid)`;
    return { ok: true as const, value: { id, batchId, clinics: delivered?.clinics ?? 0, recipients: delivered?.recipients ?? 0 } };
  });
}

/** G2: several clinics at once, each its own ONE_CLINIC message, all in one transaction: every clinic is sent or none is. */
export type SendManyResult =
  | { ok: true; value: { batchId: string; messages: number; clinics: number; recipients: number } }
  | { ok: false; code: "NOT_FOUND"; params: RefusalParams };

export async function sendToClinics(actor: ActorContext, input: { body: string; tenantIds: string[] }): Promise<SendManyResult> {
  const tenantIds = [...new Set(input.tenantIds)];
  const batchId = uuidv7();
  return withPlatformActor<SendManyResult>(actor, async (tx) => {
    if ((await tx.tenant.count({ where: { id: { in: tenantIds } } })) !== tenantIds.length) {
      return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "clinic" as const } };
    }
    let clinics = 0;
    let recipients = 0;
    for (const tenantId of tenantIds) {
      const id = uuidv7();
      await tx.operatorMessage.create({ data: { id, batchId, senderId: actor.userId, audience: "ONE_CLINIC", targetTenantId: tenantId, body: input.body.trim() } });
      const [delivered] = await tx.$queryRaw<{ clinics: number; recipients: number }[]>`SELECT * FROM deliver_operator_message(${id}::uuid)`;
      clinics += delivered?.clinics ?? 0;
      recipients += delivered?.recipients ?? 0;
    }
    return { ok: true as const, value: { batchId, messages: tenantIds.length, clinics, recipients } };
  });
}

export interface MessageRecipient {
  id: string;
  tenantId: string;
  clinicName: string;
  adminName: string;
  sentAt: Date;
  readAt: Date | null;
}

/** Step 9 B: each admin's copy of one message and whether it was read. Null when no such message exists. */
export async function listMessageRecipients(actor: ActorContext, messageId: string): Promise<MessageRecipient[] | null> {
  return withPlatformActor(actor, async (tx) => {
    if ((await tx.operatorMessage.count({ where: { id: messageId } })) === 0) return null;
    return tx.$queryRaw<MessageRecipient[]>`
      SELECT id, tenant_id AS "tenantId", clinic_name AS "clinicName", admin_name AS "adminName", sent_at AS "sentAt", read_at AS "readAt"
        FROM platform_operator_message_recipients(${messageId}::uuid)`;
  });
}

export async function listSentMessages(actor: ActorContext): Promise<SentMessage[]> {
  return withPlatformActor(actor, (tx) =>
    tx.$queryRaw<SentMessage[]>`
      SELECT id, audience::text AS audience, target_tenant_id AS "targetTenantId", target_clinic_name AS "targetClinicName", body,
             sender_name AS "senderName", created_at AS "createdAt", clinics, recipients, reads
        FROM platform_operator_messages()`,
  );
}

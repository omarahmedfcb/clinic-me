// SEED DATA, review builds only: a fake WhatsApp connection so the connected settings screens can be reviewed without Meta.
// Fake Meta ids and token; a real bot credential, its secret encrypted as in production. Only `npm run preview` turns it on.
import { uuidv7 } from "uuidv7";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withTenant } from "../../src/prisma/with-tenant.ts";
import { issueBotCredential } from "../../src/modules/bot/bot-credential.service.ts";
import { encryptSecret, loadEncryptionKey } from "../../src/modules/whatsapp/connection-crypto.ts";
import { accessTokenAad, botSecretAad } from "../../src/modules/whatsapp/whatsapp-connections.ts";
import type { ClinicBlueprint } from "./blueprint.ts";

export const REVIEW_WHATSAPP = {
  wabaId: "100000000000001",
  phoneNumberId: "100000000000002",
  displayPhoneNumber: "+20 000 000 0000 (seed data)",
  verifiedName: "SEED DATA - review build only, not a real number",
  accessToken: "seed-data-review-only-not-a-meta-token",
} as const;

export async function seedReviewWhatsApp(clinic: ClinicBlueprint, tenantId: string, actor: ActorContext, referenceDate: Date): Promise<string | null> {
  if (clinic.reviewWhatsAppConnection !== true) return null;
  if (process.env["SEED_REVIEW_WHATSAPP"] !== "on") return "skipped (SEED_REVIEW_WHATSAPP is not on; review builds set it)";
  const key = loadEncryptionKey();

  const issued = await issueBotCredential({ tenantId, actor }, referenceDate);
  if (!issued.ok) throw new Error(`seedReviewWhatsApp: clinic "${clinic.slug}" already holds a live bot credential.`);
  await withTenant(tenantId, actor, async (tx) => {
    await tx.tenant.update({ where: { id: tenantId }, data: { whatsappPhoneNumberId: REVIEW_WHATSAPP.phoneNumberId } });
    await tx.whatsAppConnection.create({
      data: injected({
        id: uuidv7(),
        wabaId: REVIEW_WHATSAPP.wabaId,
        phoneNumberId: REVIEW_WHATSAPP.phoneNumberId,
        numberMode: "NEW_NUMBER",
        displayPhoneNumber: REVIEW_WHATSAPP.displayPhoneNumber,
        verifiedName: REVIEW_WHATSAPP.verifiedName,
        accessTokenEnc: encryptSecret(REVIEW_WHATSAPP.accessToken, key, accessTokenAad(tenantId)),
        botCredentialId: issued.credentialId,
        botSecretEnc: encryptSecret(issued.secret, key, botSecretAad(tenantId)),
        connectedAt: referenceDate,
      }),
    });
  });
  return `fake connection ${REVIEW_WHATSAPP.displayPhoneNumber}, real bot credential ${issued.credentialId}`;
}

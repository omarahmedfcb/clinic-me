// Step 8 B: the clinic admin connects the clinic's own WhatsApp number from settings, with #204's Embedded Signup names.
// Local refusals come before the single-use Meta code is spent; the number, the credential and the connection land in one transaction.
import { uuidv7 } from "uuidv7";
import { prisma } from "../../prisma/client.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type ActorContext } from "../../prisma/with-tenant.ts";
import { prepareBotCredential, rekeyWithin, revokeWithin } from "../bot/bot-credential-rekey.ts";
import { encryptSecret, loadEncryptionKey } from "./connection-crypto.ts";
import {
  exchangeSignupCode,
  MetaOnboardingError,
  registerPhoneNumber,
  resolveAuthorizedNumber,
  subscribeAppToWaba,
} from "./meta-onboarding.ts";
import { runCoexistenceSync } from "./whatsapp-coexistence.ts";
import { accessTokenAad, botSecretAad } from "./whatsapp-connections.ts";
import { randomRegistrationPin } from "./whatsapp-signup-helpers.ts";

export interface ConnectInput {
  code: string;
  wabaId: string;
  phoneNumberId?: string;
  businessId?: string;
  skipRegistration: boolean;
}

export type ConnectRefusal =
  | "WHATSAPP_NOT_ENABLED"
  | "ALREADY_CONNECTED"
  | "NUMBER_ALREADY_CONNECTED"
  | "META_CODE_REJECTED"
  | "META_NUMBER_MISMATCH"
  | "META_SETUP_FAILED";

type Caller = { tenantId: string; actor: ActorContext };

function constraintOf(error: unknown): string {
  const meta = JSON.stringify((error as { meta?: unknown }).meta ?? null);
  return `${error instanceof Error ? error.message : ""} ${meta}`;
}

export async function connectWhatsApp(caller: Caller, input: ConnectInput): Promise<{ ok: true; webhookSecret: string } | { ok: false; reason: ConnectRefusal }> {
  const key = loadEncryptionKey();
  const state = await withTenant(caller.tenantId, caller.actor, async (tx) => ({
    tenant: await tx.tenant.findFirst({ where: { id: caller.tenantId }, select: { whatsappEnabled: true } }),
    connected: (await tx.whatsAppConnection.count()) > 0,
  }));
  if (state.tenant?.whatsappEnabled !== true) return { ok: false, reason: "WHATSAPP_NOT_ENABLED" };
  if (state.connected) return { ok: false, reason: "ALREADY_CONNECTED" };

  const isTaken = async (phoneNumberId: string): Promise<boolean> =>
    (await prisma.tenant.findFirst({ where: { whatsappPhoneNumberId: phoneNumberId }, select: { id: true } })) !== null;
  if (input.phoneNumberId !== undefined && (await isTaken(input.phoneNumberId))) {
    return { ok: false, reason: "NUMBER_ALREADY_CONNECTED" };
  }

  let accessToken: string;
  try {
    accessToken = (await exchangeSignupCode(input.code)).accessToken;
  } catch (error) {
    if (!(error instanceof MetaOnboardingError)) throw error;
    console.warn(`WhatsApp connect: ${error.message}`);
    return { ok: false, reason: "META_CODE_REJECTED" };
  }

  let number;
  try {
    number = await resolveAuthorizedNumber(accessToken, input.wabaId, input.phoneNumberId ?? null);
  } catch (error) {
    if (!(error instanceof MetaOnboardingError)) throw error;
    console.warn(`WhatsApp connect: ${error.message}`);
    return { ok: false, reason: "META_NUMBER_MISMATCH" };
  }
  if (number === null) return { ok: false, reason: "META_NUMBER_MISMATCH" };
  if (await isTaken(number.phoneNumberId)) return { ok: false, reason: "NUMBER_ALREADY_CONNECTED" };

  try {
    await subscribeAppToWaba(accessToken, input.wabaId);
    if (!input.skipRegistration) await registerPhoneNumber(accessToken, number.phoneNumberId, randomRegistrationPin());
  } catch (error) {
    if (!(error instanceof MetaOnboardingError)) throw error;
    console.error(`WhatsApp connect: ${error.message}`);
    return { ok: false, reason: "META_SETUP_FAILED" };
  }

  const numberMode = input.skipRegistration ? "COEXISTENCE" : "NEW_NUMBER";
  const prepared = await prepareBotCredential();
  let webhookSecret: string;
  try {
    webhookSecret = await withTenant(caller.tenantId, caller.actor, async (tx) => {
      await tx.tenant.update({ where: { id: caller.tenantId }, data: { whatsappPhoneNumberId: number.phoneNumberId } });
      const issued = await rekeyWithin(tx, caller.actor, prepared, new Date());
      await tx.whatsAppConnection.create({
        data: injected({
          id: uuidv7(),
          wabaId: input.wabaId,
          phoneNumberId: number.phoneNumberId,
          numberMode,
          businessId: input.businessId ?? null,
          displayPhoneNumber: number.displayPhoneNumber,
          verifiedName: number.verifiedName,
          accessTokenEnc: encryptSecret(accessToken, key, accessTokenAad(caller.tenantId)),
          botCredentialId: issued.credentialId,
          botSecretEnc: encryptSecret(prepared.secret, key, botSecretAad(caller.tenantId)),
        }),
      });
      return issued.webhookSecret;
    });
  } catch (error) {
    const named = constraintOf(error);
    if (named.includes("whatsapp_connections_need_enabled")) return { ok: false, reason: "WHATSAPP_NOT_ENABLED" };
    if ((error as { code?: unknown }).code === "P2002") {
      return { ok: false, reason: named.includes("phone_number_id") ? "NUMBER_ALREADY_CONNECTED" : "ALREADY_CONNECTED" };
    }
    throw error;
  }

  if (numberMode === "COEXISTENCE") void runCoexistenceSync(caller.tenantId, accessToken, number.phoneNumberId);
  return { ok: true, webhookSecret };
}

/** Issues a new bot credential and rewrites the connection's stored secret in the same transaction. */
export async function reissueConnectionCredential(caller: Caller, now: Date): Promise<{ ok: true; webhookSecret: string } | { ok: false; reason: "NO_CONNECTION" }> {
  const key = loadEncryptionKey();
  const connected = await withTenant(caller.tenantId, caller.actor, (tx) => tx.whatsAppConnection.count());
  if (connected === 0) return { ok: false, reason: "NO_CONNECTION" };

  const prepared = await prepareBotCredential();
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const { credentialId, webhookSecret } = await rekeyWithin(tx, caller.actor, prepared, now);
    const updated = await tx.whatsAppConnection.updateMany({
      where: { tenantId: caller.tenantId },
      data: { botCredentialId: credentialId, botSecretEnc: encryptSecret(prepared.secret, key, botSecretAad(caller.tenantId)) },
    });
    // The row vanished between the two reads: throwing rolls the new credential back with it.
    if (updated.count !== 1) throw new Error("The WhatsApp connection disappeared during reissue.");
    return { ok: true as const, webhookSecret };
  });
}

/** The clinic's own disconnect: the row goes, the credential is revoked and the number released, together. WhatsApp stays enabled. */
export async function disconnectWhatsApp(caller: Caller, now: Date): Promise<{ ok: true } | { ok: false; reason: "NO_CONNECTION" }> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const removed = await tx.whatsAppConnection.deleteMany({ where: { tenantId: caller.tenantId } });
    if (removed.count === 0) return { ok: false as const, reason: "NO_CONNECTION" as const };
    await revokeWithin(tx, caller.actor, now);
    await tx.tenant.update({ where: { id: caller.tenantId }, data: { whatsappPhoneNumberId: null } });
    return { ok: true as const };
  });
}

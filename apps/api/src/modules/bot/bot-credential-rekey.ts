// Step 8 B: a fresh bot credential written inside the caller's transaction, so connecting WhatsApp or reissuing the
// credential swaps it and the connection's stored secret together or not at all. The plaintext never leaves the server.
import { randomBytes } from "node:crypto";
import { uuidv7 } from "uuidv7";
import { prisma } from "../../prisma/client.ts";
import { injected } from "../../prisma/injected.ts";
import type { ActorContext, TransactionClient } from "../../prisma/with-tenant.ts";
import { hashPassword } from "../auth/password.ts";
import { botUserIdentifier } from "./bot-identifier.ts";
import { generateWebhookSecret } from "./webhook-signing.ts";

export interface PreparedCredential {
  botUserId: string;
  secret: string;
  secretHash: string;
}

/** The slow half, outside any transaction: the bot's global user row and the Argon2id hash. */
export async function prepareBotCredential(): Promise<PreparedCredential> {
  const secret = randomBytes(32).toString("base64url");
  const secretHash = await hashPassword(secret);
  const botUserId = uuidv7();
  await prisma.user.create({
    data: {
      id: botUserId,
      phoneE164: botUserIdentifier(),
      passwordHash: "bot-credentials-do-not-use-a-password",
      fullName: "WhatsApp bot",
      status: "ACTIVE",
    },
  });
  return { botUserId, secret, secretHash };
}

/** Revokes the live credential (if any) and suspends its membership, then writes the prepared one. */
export async function rekeyWithin(
  tx: TransactionClient,
  actor: ActorContext,
  prepared: PreparedCredential,
  now: Date,
): Promise<{ credentialId: string; webhookSecret: string }> {
  const live = await tx.botCredential.findFirst({ where: { revokedAt: null }, select: { webhookUrl: true } });
  await revokeWithin(tx, actor, now);

  const membershipId = uuidv7();
  await tx.membership.create({
    data: injected({ id: membershipId, userId: prepared.botUserId, role: "AI_AGENT", status: "ACTIVE" }),
  });
  const credentialId = uuidv7();
  // The webhook keeps its address; its new signing secret is returned once, to be shown once and never read back.
  const webhookSecret = generateWebhookSecret();
  await tx.botCredential.create({
    data: injected({
      id: credentialId,
      membershipId,
      secretHash: prepared.secretHash,
      issuedByUserId: actor.userId,
      issuedAt: now,
      webhookUrl: live?.webhookUrl ?? null,
      webhookSecret,
    }),
  });
  return { credentialId, webhookSecret };
}

/** Revokes the live credential and suspends its membership; null when there is none. */
export async function revokeWithin(tx: TransactionClient, actor: ActorContext, now: Date): Promise<string | null> {
  const live = await tx.botCredential.findFirst({ where: { revokedAt: null }, select: { id: true, membershipId: true } });
  if (live === null) return null;
  await tx.botCredential.update({ where: { id: live.id }, data: { revokedAt: now, revokedByUserId: actor.userId } });
  await tx.membership.update({ where: { id: live.membershipId }, data: { status: "SUSPENDED" } });
  return live.id;
}

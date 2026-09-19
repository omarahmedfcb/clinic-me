// Issues the sandbox clinic's bot credential and points its webhook at the local echo receiver.
// Prints the three values as JSON on stdout, for the preview script's banner. Review builds only.

import { prisma } from "../src/prisma/client.ts";
import { withTenant } from "../src/prisma/with-tenant.ts";
import { systemActor } from "../src/modules/audit/system-actor.ts";
import { assertSandboxScriptAllowed } from "../src/modules/bot/sandbox-policy.ts";
import {
  issueBotCredential,
  revokeBotCredential,
  setWebhookUrl,
} from "../src/modules/bot/bot-credential.service.ts";

/** Where the echo receiver listens. Passed in so the preview script owns the port, not this file. */
const WEBHOOK_URL = process.env["SANDBOX_WEBHOOK_URL"] ?? "http://localhost:5183/webhook";

async function main(): Promise<void> {
  assertSandboxScriptAllowed("sandbox-bot");

  // The first seeded clinic, by creation order, so "the sandbox clinic" means the same clinic on
  // both sides of a conversation about a bug.
  const tenant = await prisma.tenant.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true, name: true } });
  if (tenant === null) throw new Error("sandbox-bot: no clinic in this database. Seed it first.");

  const actor = await systemActor();
  const ctx = { tenantId: tenant.id, actor };

  // Re-issued every time, so a rebuilt sandbox never hands out a credential the database no longer
  // honours — and revoking first is the only way past "one live credential per clinic".
  await revokeBotCredential(ctx, new Date());

  const issued = await issueBotCredential(ctx, new Date());
  if (!issued.ok) throw new Error(`sandbox-bot: could not issue a credential (${issued.code}).`);

  const url = await setWebhookUrl(ctx, WEBHOOK_URL);
  if (!url.ok) throw new Error("sandbox-bot: issued a credential and then could not find it.");

  // A live token as well, so the acceptance suite and a first curl need no second step.
  process.stdout.write(
    JSON.stringify({
      clinicId: tenant.id,
      clinicName: tenant.name,
      credentialId: issued.credentialId,
      secret: issued.secret,
      webhookSecret: issued.webhookSecret,
      webhookUrl: WEBHOOK_URL,
    }),
  );
}

main()
  .catch((error: unknown) => {
    console.error("sandbox-bot failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });

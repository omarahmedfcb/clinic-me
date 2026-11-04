// From #204: "resume all" hands every chat of this clinic still paused back to the bot, and no other clinic's.
import { randomUUID } from "node:crypto";
import { resumeAllBots } from "../../src/modules/whatsapp/whatsapp-handoff.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

describe("resume all paused chats", () => {
  let a: ClinicFixture;
  let b: ClinicFixture;
  const NOW = new Date("2026-11-03T10:00:00Z");
  const LATER = new Date(NOW.getTime() + 60 * 60_000);
  const EARLIER = new Date(NOW.getTime() - 60 * 60_000);

  const chat = (clinic: ClinicFixture, pausedUntil: Date | null): Promise<string> =>
    withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => {
      const contactId = randomUUID();
      const id = randomUUID();
      await tx.contact.create({ data: injected({ id: contactId, phoneE164: `+2010${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}` }) });
      await tx.conversation.create({
        data: injected({ id, contactId, externalConversationId: id, status: "OPEN", openedAt: EARLIER, botPausedUntil: pausedUntil, botPausedReason: pausedUntil === null ? null : "STAFF_REPLY" }),
      });
      return id;
    });
  const pausedUntil = (clinic: ClinicFixture, id: string) =>
    withTenant(clinic.tenantId, actorFor(clinic.userId), async (tx) => (await tx.conversation.findFirstOrThrow({ where: { id }, select: { botPausedUntil: true } })).botPausedUntil);

  beforeAll(async () => {
    a = await seedClinic();
    b = await seedClinic();
  });
  afterAll(async () => {
    await teardownClinic(a);
    await teardownClinic(b);
  });

  test("this clinic's paused chats are resumed and counted; a lapsed pause and another clinic's are left alone", async () => {
    const one = await chat(a, LATER);
    const two = await chat(a, LATER);
    const lapsed = await chat(a, EARLIER);
    const elsewhere = await chat(b, LATER);

    expect(await resumeAllBots(a.tenantId, actorFor(a.userId), NOW)).toBe(2);
    expect(await pausedUntil(a, one)).toBeNull();
    expect(await pausedUntil(a, two)).toBeNull();
    expect(await pausedUntil(a, lapsed)).toEqual(EARLIER);
    expect(await pausedUntil(b, elsewhere)).toEqual(LATER);
    expect(await resumeAllBots(a.tenantId, actorFor(a.userId), NOW)).toBe(0);
  });
});

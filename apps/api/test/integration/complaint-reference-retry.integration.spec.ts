// A complaint whose first id collides is retried with a fresh one and filed: each attempt is its own transaction,
// because a caught unique violation aborts the transaction it happened in (25P02), and a retry inside it can never succeed.
import { createComplaint } from "../../src/modules/bot/bot.service.ts";
import { actorFor, type ClinicFixture, seedClinic, teardownClinic } from "./fixtures.ts";

const mockNextIds: string[] = [];
jest.mock("uuidv7", () => {
  const actual = jest.requireActual<typeof import("uuidv7")>("uuidv7");
  return { ...actual, uuidv7: () => mockNextIds.shift() ?? actual.uuidv7() };
});

describe("filing a complaint", () => {
  let clinic: ClinicFixture;
  beforeAll(async () => {
    clinic = await seedClinic();
  });
  afterAll(async () => {
    await teardownClinic(clinic);
  });

  test("a collision on the first id is retried with a fresh one, and the complaint is filed", async () => {
    const ctx = { tenantId: clinic.tenantId, actor: actorFor(clinic.userId), role: "AI_AGENT" as const, membershipId: clinic.membershipId };
    const input = { patientId: clinic.patientId, description: "complaint", source: "WHATSAPP" as const };
    const first = await createComplaint(ctx, input, new Date());
    if (!first.ok) throw new Error("the first complaint was not filed");

    mockNextIds.push(first.complaintId);
    const second = await createComplaint(ctx, input, new Date());
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.complaintId).not.toBe(first.complaintId);
  });

  test("two complaints filed in the same instant get different references", async () => {
    const ctx = { tenantId: clinic.tenantId, actor: actorFor(clinic.userId), role: "AI_AGENT" as const, membershipId: clinic.membershipId };
    const input = { patientId: clinic.patientId, description: "complaint", source: "WHATSAPP" as const };
    const [a, b] = await Promise.all([createComplaint(ctx, input, new Date()), createComplaint(ctx, input, new Date())]);
    expect(a.ok && b.ok && a.referenceNumber !== b.referenceNumber).toBe(true);
  });
});

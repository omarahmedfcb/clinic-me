// 2c: the rulings generator. On the 2026-11-09 evidence it reproduces exactly the committed production rulings; a row its
// rules do not cover comes out unruled, so measure stops on it on deploy day.
import { readFileSync } from "node:fs";
import path from "node:path";

type Propose = typeof import("../../../../scripts/ops/timestamp-correction/propose.mjs");
type Evidence = import("../../../../scripts/ops/timestamp-correction/propose.mjs").Evidence;

const H = 3_600_000;
const FIXTURE = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "timestamp-evidence-2026-11-08.json"), "utf8")) as Evidence;
const COMMITTED = JSON.parse(readFileSync(path.resolve(__dirname, "..", "..", "..", "..", "scripts", "ops", "timestamp-correction", "rulings-production-2026-11.json"), "utf8")) as { tables: unknown; rows: { table: string; id: string; column: string; decision: string }[] };
const decisions = (rows: { table: string; id: string; column: string; decision: string }[]) => rows.map((r) => `${r.table}|${r.id}|${r.column}|${r.decision}`).sort();

describe("the timestamp correction's rulings generator (2c)", () => {
  let p: Propose;
  beforeAll(async () => {
    p = await import("../../../../scripts/ops/timestamp-correction/propose.mjs");
  });

  test("on the evidence of 2026-11-08 it proposes exactly the rulings committed for production, and leaves nothing unruled", () => {
    const proposed = p.proposeRows(FIXTURE);
    expect(proposed.unruled).toEqual([]);
    expect(decisions(proposed.rows)).toEqual(decisions(COMMITTED.rows));
    expect(p.TABLE_CLASSES).toEqual(COMMITTED.tables);
  });

  test("the platform reader, a machine identity a migration inserts by SQL, is kept like the system actor", () => {
    const reader = { id: "019b76da-a800-7000-8000-000000000002", isOperator: false, membershipAuditMinusCreatedMs: null };
    const out = p.proposeRows({ ...FIXTURE, users: [...FIXTURE.users, reader] });
    expect(out.unruled).toEqual([]);
    expect(out.rows.filter((r) => r.id === reader.id).map((r) => r.decision)).toEqual(["keep", "keep"]);
  });

  test("a user that is neither the system actor nor created by Prisma is left unruled", () => {
    const odd = { id: "00000000-0000-4000-8000-0000000000aa", isOperator: false, membershipAuditMinusCreatedMs: 0 };
    const out = p.proposeRows({ ...FIXTURE, users: [...FIXTURE.users, odd] });
    expect(out.unruled).toEqual([{ table: "users", id: odd.id, why: "NEITHER_THE_SYSTEM_ACTOR_NOR_A_PRISMA_CREATED_USER" }]);
    expect(out.rows.some((r) => r.id === odd.id)).toBe(false);
  });

  test("an intent of an unknown kind, or a trigger kind not at its event's time, is left unruled", () => {
    const unknown = { id: "00000000-0000-4000-8000-0000000000bb", kind: "SOMETHING_NEW", eventAuditMinusCreatedMs: null };
    const late = { id: "00000000-0000-4000-8000-0000000000cc", kind: "CALL_IN", eventAuditMinusCreatedMs: 8 * H };
    const out = p.proposeRows({ ...FIXTURE, intents: [...FIXTURE.intents, unknown, late] });
    expect(out.unruled.map((u) => u.why).sort()).toEqual(["TRIGGER_KIND_NOT_AT_ITS_EVENT_TIME", "UNKNOWN_KIND_SOMETHING_NEW"]);
  });

  test("a proposal that disagrees with a committed ruling is reported, and agreement or a new row is not", () => {
    const first = COMMITTED.rows[0]!;
    const flipped = { ...first, decision: first.decision === "keep" ? "shift" : "keep", evidence: "" } as never;
    const fresh = { table: "users", id: "00000000-0000-4000-8000-0000000000ff", column: "created_at", decision: "shift", evidence: "" } as never;
    expect(p.disagreements([fresh, { ...first, evidence: "" } as never], COMMITTED.rows as never)).toEqual([]);
    expect(p.disagreements([flipped], COMMITTED.rows as never)).toEqual([{ table: first.table, id: first.id, column: first.column, why: `DISAGREES_WITH_THE_COMMITTED_RULING_${first.decision}` }]);
  });

  test("a conversation where both choices, or neither, follow its last message is left unruled", () => {
    const both = { id: "00000000-0000-4000-8000-0000000000dd", updatedMs: Date.parse("2026-11-08T12:00:00Z"), lastMessageCorrectedMs: Date.parse("2026-11-08T10:00:00Z") };
    const neither = { id: "00000000-0000-4000-8000-0000000000ee", updatedMs: Date.parse("2026-11-08T00:00:00Z"), lastMessageCorrectedMs: Date.parse("2026-11-08T12:00:00Z") };
    const out = p.proposeRows({ ...FIXTURE, conversations: [...FIXTURE.conversations, both, neither] });
    expect(out.unruled.map((u) => u.why).sort()).toEqual(["BOTH_CHOICES_FOLLOW_THE_LAST_MESSAGE", "NEITHER_CHOICE_FOLLOWS_THE_LAST_MESSAGE"]);
  });
});

// 2c: the correction's decisions, pure. The offset is measured, never assumed; ~0 and odd values refuse; a column is
// shifted only when the write that set its current value was Prisma's; anything unexplained stops the run.
type Decide = typeof import("../../../../scripts/ops/timestamp-correction/decide.mjs");

const H = 3_600_000;
const T = Date.parse("2026-11-01T10:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

describe("the timestamp correction's decisions (2c)", () => {
  let d: Decide;
  beforeAll(async () => {
    d = await import("../../../../scripts/ops/timestamp-correction/decide.mjs");
  });

  test("the offset is measured from the data: +08 writes give eight hours", () => {
    expect(d.measureOffset([8 * H + 900, 8 * H + 2_000, 50, 8 * H + 30_000])).toMatchObject({ ok: true, hours: 8, offsetMs: 8 * H });
  });

  test("a fresh or already corrected database measures ~0 and refuses", () => {
    expect(d.measureOffset([10, 900, 2_000])).toMatchObject({ ok: false, reason: "FRESH_OR_ALREADY_CORRECTED" });
    expect(d.measureOffset([])).toMatchObject({ ok: false, reason: "FRESH_OR_ALREADY_CORRECTED" });
  });

  test("an offset that is not a whole hour within tolerance refuses as unexpected", () => {
    expect(d.measureOffset([3.5 * H, 3.5 * H, 3.5 * H])).toMatchObject({ ok: false, reason: "UNEXPECTED_OFFSET" });
    expect(d.measureOffset([20 * H, 20 * H])).toMatchObject({ ok: false, reason: "UNEXPECTED_OFFSET" });
  });

  test("a row Prisma created under +08 is shifted, column by column", () => {
    const created = { created_at: iso(T - 8 * H), scheduled_start: iso(T + 40 * H) };
    expect(d.decideAuditedRow(created, [{ atMs: T, previous: null, next: created }], ["created_at", "scheduled_start"], 8 * H))
      .toEqual({ shift: ["created_at", "scheduled_start"], unexplained: [] });
  });

  test("a row SQL stamped is kept, and a later Prisma update shifts only what it set", () => {
    const created = { created_at: iso(T), suspended_at: null, updated_at: iso(T) };
    const updated = { created_at: iso(T), suspended_at: iso(T + 1 * H - 8 * H), updated_at: iso(T + 1 * H - 8 * H) };
    const writes = [{ atMs: T, previous: null, next: created }, { atMs: T + 1 * H, previous: created, next: updated }];
    expect(d.decideAuditedRow(updated, writes, ["created_at", "suspended_at", "updated_at"], 8 * H))
      .toEqual({ shift: ["suspended_at", "updated_at"], unexplained: [] });
  });

  test("a value nothing in the audit trail wrote, or that changed outside it, stops the run", () => {
    const row = { created_at: iso(T - 8 * H) };
    expect(d.decideAuditedRow(row, [], ["created_at"], 8 * H).unexplained).toEqual([{ column: "created_at", why: "NO_AUDIT_STAMP" }]);
    const audited = { created_at: iso(T - 8 * H - 5 * H) };
    expect(d.decideAuditedRow(row, [{ atMs: T, previous: null, next: audited }], ["created_at"], 8 * H).unexplained[0]?.why).toBe("CHANGED_OUTSIDE_THE_AUDIT_TRAIL");
  });

  test("a write whose values fit neither clock is undetermined, never guessed", () => {
    const row = { created_at: iso(T - 3 * H) };
    expect(d.decideAuditedRow(row, [{ atMs: T, previous: null, next: row }], ["created_at"], 8 * H).unexplained[0]?.why).toBe("UNDETERMINED");
  });

  test("an unaudited table shifts app columns, keeps database ones, sends mixed ones to row rulings, and refuses the rest holding values", () => {
    expect(d.decideUnauditedTable({ a: "app", b: "database", c: "mixed", e: "unwritten" }, { a: 3, b: 2, c: 0, e: 0 })).toEqual({ shift: ["a"], perRow: [], refused: [] });
    expect(d.decideUnauditedTable({ c: "mixed" }, { c: 1 })).toEqual({ shift: [], perRow: ["c"], refused: [] });
    expect(d.decideUnauditedTable({ e: "unwritten" }, { e: 2 }).refused).toEqual([{ column: "e", kind: "unwritten", values: 2 }]);
    expect(d.decideUnauditedTable({}, { z: 4 }).refused).toEqual([{ column: "z", kind: "UNLISTED", values: 4 }]);
  });

  test("row rulings decide each value they name, and a value without one is missing, never guessed", () => {
    const rulings = new Map<string, "keep" | "shift">([["r1|created_at", "keep"], ["r2|created_at", "shift"]]);
    expect(d.applyRowRulings([{ id: "r1", column: "created_at" }, { id: "r2", column: "created_at" }, { id: "r3", column: "created_at" }], rulings)).toEqual({
      keep: [{ id: "r1", column: "created_at" }], shift: [{ id: "r2", column: "created_at" }], missing: [{ id: "r3", column: "created_at" }],
    });
  });

  test("writes of one instant follow their before-and-after chain, whatever order they arrive in (rehearsal of 2026-11-21)", () => {
    const create = { atMs: T, previous: null, next: { updated_at: iso(T - 8 * H), note: "a" } };
    const first = { atMs: T + 60_000, previous: create.next, next: { updated_at: iso(T + 60_000 - 8 * H), note: "b" } };
    const second = { atMs: T + 60_000, previous: first.next, next: { updated_at: iso(T + 60_007 - 8 * H), note: "c" } };
    expect(d.inChainOrder([create, second, first])).toEqual([create, first, second]);
    expect(d.decideAuditedRow({ updated_at: second.next.updated_at }, d.inChainOrder([create, second, first]), ["updated_at"], 8 * H).unexplained).toEqual([]);
    expect(d.decideAuditedRow({ updated_at: second.next.updated_at }, [create, second, first], ["updated_at"], 8 * H).unexplained).toHaveLength(1);
  });

  test("a group of one instant with no single chain is left as it came, so measure stops rather than guesses", () => {
    const a = { atMs: T, previous: { note: "x" }, next: { note: "y" } };
    const b = { atMs: T, previous: { note: "x" }, next: { note: "z" } };
    expect(d.inChainOrder([b, a])).toEqual([b, a]);
  });
});

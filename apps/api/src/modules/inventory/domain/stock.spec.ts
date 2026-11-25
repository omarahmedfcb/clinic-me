// INVENTORY-DESIGN §2-3, §6: every rule of consumption, the reorder level and the warnings, one row each. Today is 2026-11-24.
import { batchWarning, isLow, planConsumption, reorderLevel, type BatchStock } from "./stock.ts";

const TODAY = "2026-11-24";
let seq = 0;
const batch = (expiryDate: string | null, remaining: number, id?: string): BatchStock => {
  seq += 1;
  return { id: id ?? `b${seq}`, expiryDate, remaining, createdAt: new Date(2026, 0, 1, 0, seq) };
};

describe("consumption (§3, §9 Q2-Q3)", () => {
  test("the earliest expiry is drawn first, across batches", () => {
    const later = batch("2027-03-01", 10, "later");
    const sooner = batch("2026-12-15", 4, "sooner");
    expect(planConsumption([later, sooner], 6, TODAY)).toEqual({ draws: [{ batchId: "sooner", quantity: 4 }, { batchId: "later", quantity: 2 }], shortfall: 0 });
  });

  test("an expired batch is skipped even though its expiry is earliest", () => {
    const expired = batch("2026-11-01", 20, "expired");
    const good = batch("2027-01-01", 5, "good");
    expect(planConsumption([expired, good], 3, TODAY)).toEqual({ draws: [{ batchId: "good", quantity: 3 }], shortfall: 0 });
  });

  test("a batch expiring today is still used; yesterday's is not", () => {
    expect(planConsumption([batch("2026-11-24", 2, "today")], 1, TODAY).draws).toEqual([{ batchId: "today", quantity: 1 }]);
    expect(planConsumption([batch("2026-11-23", 2, "yesterday")], 1, TODAY)).toEqual({ draws: [], shortfall: 1 });
  });

  test("a batch with no expiry goes last", () => {
    const undated = batch(null, 10, "undated");
    const dated = batch("2027-06-01", 1, "dated");
    expect(planConsumption([undated, dated], 3, TODAY).draws).toEqual([{ batchId: "dated", quantity: 1 }, { batchId: "undated", quantity: 2 }]);
  });

  test("equal expiries go in the order they arrived", () => {
    const first = batch("2027-01-01", 1, "first");
    const second = batch("2027-01-01", 1, "second");
    expect(planConsumption([second, first], 2, TODAY).draws.map((d) => d.batchId)).toEqual(["first", "second"]);
  });

  test("what the batches cannot cover is a shortfall, never a refusal", () => {
    expect(planConsumption([batch("2027-01-01", 2, "only")], 5, TODAY)).toEqual({ draws: [{ batchId: "only", quantity: 2 }], shortfall: 3 });
    expect(planConsumption([], 4, TODAY)).toEqual({ draws: [], shortfall: 4 });
  });

  test("an empty batch is passed over", () => {
    expect(planConsumption([batch("2026-12-01", 0, "empty"), batch("2027-01-01", 3, "full")], 1, TODAY).draws).toEqual([{ batchId: "full", quantity: 1 }]);
  });
});

describe("the reorder level (§2)", () => {
  test.each([
    ["an explicit level replaces the default", 7, 200, { level: 7, source: "SET" }],
    ["the default is 10% of the last purchase, rounded up", null, 45, { level: 5, source: "DEFAULT" }],
    ["10% of exactly 50 is 5", null, 50, { level: 5, source: "DEFAULT" }],
    ["a purchase of 3 still warns at 1", null, 3, { level: 1, source: "DEFAULT" }],
    ["an item never purchased has no level", null, null, { level: null, source: "NONE" }],
  ])("%s", (_name, explicit, last, expected) => {
    expect(reorderLevel(explicit, last)).toEqual(expected);
  });

  test("low is at or under the level, and anything negative is low", () => {
    expect([isLow(5, 5), isLow(6, 5), isLow(-1, null), isLow(0, null)]).toEqual([true, false, true, false]);
  });
});

describe("batch warnings (§6)", () => {
  test.each([
    ["expired and still holding stock", "2026-11-20", 3, 60, "EXPIRED"],
    ["expiring within the item's warning days", "2026-12-20", 3, 60, "EXPIRING"],
    ["exactly on the last warning day", "2027-01-23", 3, 60, "EXPIRING"],
    ["beyond the warning days", "2027-01-24", 3, 60, null],
    ["expired but empty is not a warning", "2026-11-20", 0, 60, null],
    ["no expiry is never a warning", null, 3, 60, null],
  ])("%s", (_name, expiry, remaining, days, expected) => {
    expect(batchWarning(expiry, remaining, days, TODAY)).toBe(expected);
  });
});

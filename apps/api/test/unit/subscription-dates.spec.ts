// From #204: the subscription range rules, at their boundaries, with the clock passed in.
import { addDays, localDay, planSubscription, subscriptionPhase } from "../../src/modules/platform/subscription-dates.ts";

const CAIRO = "Africa/Cairo";
// 23:30 UTC on 2 Nov is already 3 Nov in Cairo (UTC+2): the clinic's own day decides.
const NOW = new Date("2026-11-02T23:30:00Z");

describe("the subscription range", () => {
  test("today is the clinic's own day, not UTC's", () => {
    expect(localDay(NOW, CAIRO)).toBe("2026-11-03");
    expect(localDay(NOW, "UTC")).toBe("2026-11-02");
  });

  test("the phase: none, not started, running on both edge days, ended the day after", () => {
    expect(subscriptionPhase(null, null, NOW, CAIRO)).toBe("NONE");
    expect(subscriptionPhase("2026-11-04", "2026-12-31", NOW, CAIRO)).toBe("NOT_STARTED");
    expect(subscriptionPhase("2026-11-03", "2026-12-31", NOW, CAIRO)).toBe("RUNNING");
    expect(subscriptionPhase("2026-10-01", "2026-11-03", NOW, CAIRO)).toBe("RUNNING");
    expect(subscriptionPhase("2026-10-01", "2026-11-02", NOW, CAIRO)).toBe("ENDED");
  });

  test("a new range: neither day in the past, and the end not before the start", () => {
    const none = { startsOn: null, endsOn: null };
    expect(planSubscription(none, { startsOn: "2026-11-03", endsOn: "2027-11-02" }, NOW, CAIRO)).toEqual({ ok: true, startsOn: "2026-11-03", endsOn: "2027-11-02" });
    expect(planSubscription(none, { startsOn: "2026-11-02", endsOn: "2027-11-02" }, NOW, CAIRO)).toMatchObject({ ok: false, code: "DATE_IN_PAST", field: "subscriptionStartsOn" });
    expect(planSubscription(none, { startsOn: "2026-12-01", endsOn: "2026-11-30" }, NOW, CAIRO)).toMatchObject({ ok: false, code: "INVALID_DATE_RANGE", field: "renewalOn" });
    expect(planSubscription(none, { startsOn: "2026-13-01", endsOn: "2027-01-01" }, NOW, CAIRO)).toMatchObject({ ok: false, code: "INVALID_DATE_RANGE" });
  });

  test("a renewal that touches or overlaps the running range extends it; one that leaves a gap is refused", () => {
    const running = { startsOn: "2026-10-01", endsOn: "2026-12-31" };
    expect(planSubscription(running, { startsOn: "2027-01-01", endsOn: "2027-12-31" }, NOW, CAIRO)).toEqual({ ok: true, startsOn: "2026-10-01", endsOn: "2027-12-31" });
    expect(planSubscription(running, { startsOn: "2026-12-15", endsOn: "2027-06-30" }, NOW, CAIRO)).toEqual({ ok: true, startsOn: "2026-10-01", endsOn: "2027-06-30" });
    expect(planSubscription(running, { startsOn: "2027-01-02", endsOn: "2027-12-31" }, NOW, CAIRO)).toMatchObject({ ok: false, code: "SUBSCRIPTION_GAP" });
  });

  test("after a range that ended, the new one replaces it: the lapse was a lapse", () => {
    const ended = { startsOn: "2026-01-01", endsOn: "2026-10-31" };
    expect(planSubscription(ended, { startsOn: "2026-11-10", endsOn: "2027-11-09" }, NOW, CAIRO)).toEqual({ ok: true, startsOn: "2026-11-10", endsOn: "2027-11-09" });
  });

  test("calendar arithmetic crosses months and years without a timezone", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });
});

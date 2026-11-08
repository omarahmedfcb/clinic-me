import { HANDOFF_PAUSE_MS, staffPauseUntil } from "../../src/modules/whatsapp/handoff-pause.ts";

// Pins the staff-reply pause: two minutes, counted from the last staff reply and never from the clock.

describe("the staff-reply pause", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  test("lasts two minutes", () => {
    expect(HANDOFF_PAUSE_MS).toBe(120_000);
  });

  test("ends two minutes after the reply it is given, whatever the clock says", () => {
    jest.useFakeTimers({ now: new Date("2031-06-01T12:00:00Z") });
    expect(staffPauseUntil(new Date("2026-11-08T09:00:00Z")).toISOString()).toBe("2026-11-08T09:02:00.000Z");
  });

  test("is measured from the LAST staff reply, so each reply moves the end", () => {
    const replies = ["2026-11-08T09:00:00Z", "2026-11-08T09:01:30Z", "2026-11-08T09:03:10Z"].map((t) => new Date(t));
    expect(replies.map((reply) => staffPauseUntil(reply).toISOString())).toEqual([
      "2026-11-08T09:02:00.000Z",
      "2026-11-08T09:03:30.000Z",
      "2026-11-08T09:05:10.000Z",
    ]);
  });
});

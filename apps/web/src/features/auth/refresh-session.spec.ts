// QA 2026-11-28 B3: a 429 on refresh is "wait", never "signed out"; a refused refresh still is.
import { afterEach, describe, expect, test, vi } from "vitest";
import { refreshAccessToken } from "./refresh-session.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("refreshing the session", () => {
  test("a 429 waits for Retry-After and tries again, and the session survives", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": "2" } }))
      .mockResolvedValueOnce(Response.json({ accessToken: "fresh" }));
    vi.stubGlobal("fetch", fetchMock);

    const refreshed = refreshAccessToken();
    await vi.advanceTimersByTimeAsync(1_900);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    await expect(refreshed).resolves.toBe("fresh");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("the wait is said while it lasts, and a Retry-After of a quarter hour waits a minute at most", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": "900" } }))
      .mockResolvedValueOnce(Response.json({ accessToken: "fresh" }));
    vi.stubGlobal("fetch", fetchMock);
    const waits: number[] = [];

    const refreshed = refreshAccessToken((seconds) => waits.push(seconds));
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(refreshed).resolves.toBe("fresh");
    expect(waits).toEqual([60]);
  });

  test("a refused refresh is still the end of the session", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 401 })));
    await expect(refreshAccessToken()).resolves.toBeNull();
  });
});

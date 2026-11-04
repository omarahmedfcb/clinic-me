// From #204: a 403 naming SUBSCRIPTION_EXPIRED is said as such; any other 403 is still "wrong number or password".
import { afterEach, describe, expect, test, vi } from "vitest";
import { login } from "./login-api.ts";

const answer = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })));

afterEach(() => vi.unstubAllGlobals());

describe("signing in to an expired clinic", () => {
  test("SUBSCRIPTION_EXPIRED is told as the expiry, and retrying will not help", async () => {
    answer(403, { code: "SUBSCRIPTION_EXPIRED", params: {} });
    expect(await login("+201000000000", "x")).toEqual({ ok: false, messageKey: "login.error.subscriptionExpired", retryable: false });
  });

  test("any other refusal stays the usual one", async () => {
    answer(403, { code: "SOMETHING_ELSE" });
    expect(await login("+201000000000", "x")).toMatchObject({ ok: false, messageKey: "login.error.invalid" });
  });
});

import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AuthModule } from "../../src/modules/auth/auth.module.ts";
import { AUTH_THROTTLE_LIMITS } from "../../src/modules/auth/auth-throttle.ts";
import { prisma } from "../../src/prisma/client.ts";

/**
 * Is the auth throttler's storage shared between Nest applications in one process?
 *
 * This exists because a full integration run failed once on
 * `auth endpoints › the per-IP bucket catches a spray`, then passed alone and passed on the next
 * full run. An intermittent failure in a rate-limit test has exactly two explanations, and they
 * need opposite fixes:
 *
 *   - **shared storage** — one spec's requests consume another spec's budget, so test *order*
 *     decides the result and CI will fail at the worst possible moment; or
 *   - **something else** — in which case "fixing the isolation" would be changing code that was
 *     never the cause, and the real fault would still be there.
 *
 * So it is answered rather than assumed. Two applications are stood up in the same process, each
 * importing `AuthModule`, and one is driven to the edge of the per-IP limit from an address the
 * other then uses. If the second app refuses that address, storage is shared.
 */
describe("auth throttler isolation between applications", () => {
  let appA: NestExpressApplication;
  let appB: NestExpressApplication;
  let urlA: string;
  let urlB: string;

  const SHARED_IP = "203.0.113.77";

  const create = async (): Promise<[NestExpressApplication, string]> => {
    const app = await NestFactory.create<NestExpressApplication>(AuthModule, { logger: false });
    app.set("trust proxy", 1);
    await app.init();
    await app.listen(0, "127.0.0.1");
    const url = `http://127.0.0.1:${((app.getHttpServer() as Server).address() as AddressInfo).port}`;
    return [app, url];
  };

  const attempt = async (base: string, ip: string, identifier: string): Promise<number> => {
    const response = await fetch(`${base}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ identifier, password: "definitely-not-the-password" }),
    });
    return response.status;
  };

  beforeAll(async () => {
    [appA, urlA] = await create();
    [appB, urlB] = await create();
  });

  afterAll(async () => {
    if (appA !== undefined) await appA.close();
    if (appB !== undefined) await appB.close();
    await prisma.$disconnect();
  });

  it("one application's per-IP budget does not consume another's", async () => {
    // Exhaust the shared address on A. Every identifier distinct, so only the IP bucket fills.
    const onA: number[] = [];
    for (let i = 0; i <= AUTH_THROTTLE_LIMITS.ip; i += 1) {
      onA.push(await attempt(urlA, SHARED_IP, `+2012${String(i).padStart(8, "0")}`));
    }
    expect(onA.at(-1)).toBe(429);

    // The same address, on a second application in the same process.
    const onB = await attempt(urlB, SHARED_IP, "+201299999999");

    // 429 here would mean the storage is process-wide, and every rate-limit assertion in the suite
    // would depend on which spec ran first.
    expect(onB).not.toBe(429);
  });
});

// QA 2026-11-28 B3: the refresh throttle counts per session (refresh family), not per address, and its 429 names Retry-After.
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { NestFactory } from "@nestjs/core";
import { ValidationPipe } from "@nestjs/common";
import cookieParser from "cookie-parser";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AuthModule } from "../../src/modules/auth/auth.module.ts";
import { AUTH_THROTTLE_LIMITS } from "../../src/modules/auth/auth-throttle.ts";
import { issueSession } from "../../src/modules/auth/refresh-tokens.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestTenant, createTestUser, deleteTestTenant, deleteTestUser } from "./fixtures.ts";

describe("the refresh throttle", () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let tenantId: string;
  let userId: string;
  let membershipId: string;

  const refresh = async (cookie: string, ip: string): Promise<{ status: number; cookie: string; retryAfter: string | null }> => {
    const response = await fetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { cookie: `clinic_os_refresh=${cookie}`, "x-forwarded-for": ip },
    });
    const next = /clinic_os_refresh=([^;]+)/.exec(response.headers.get("set-cookie") ?? "")?.[1] ?? cookie;
    return { status: response.status, cookie: next, retryAfter: response.headers.get("retry-after") };
  };

  /** One reload is one refresh: `times` reloads in a row on one session, each presenting the cookie the last one set. */
  const reloads = async (times: number, ip: string): Promise<number[]> => {
    let { refreshToken: cookie } = await issueSession(userId, membershipId, ip, "jest");
    const statuses: number[] = [];
    for (let i = 0; i < times; i += 1) {
      const reply = await refresh(cookie, ip);
      statuses.push(reply.status);
      cookie = reply.cookie;
    }
    return statuses;
  };

  beforeAll(async () => {
    tenantId = await createTestTenant();
    userId = await createTestUser();
    membershipId = randomUUID();
    await withTenant(tenantId, actorFor(userId), (tx) =>
      tx.membership.create({ data: injected({ id: membershipId, userId, role: "RECEPTIONIST", status: "ACTIVE" }) }),
    );
    app = await NestFactory.create<NestExpressApplication>(AuthModule, { logger: false });
    app.set("trust proxy", 1);
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${((app.getHttpServer() as Server).address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    await deleteTestUser(userId).catch(() => undefined);
    await deleteTestTenant(tenantId).catch(() => undefined);
  });

  test("a clinic behind one address reloads all morning: thirty reloads on each of three sessions, every one refreshed", async () => {
    const ip = "203.0.113.31";
    for (let session = 0; session < 3; session += 1) {
      expect(await reloads(30, ip)).toEqual(Array(30).fill(200));
    }
  });

  test("one session is still limited, and the 429 carries Retry-After, which another session on the same address does not feel", async () => {
    const ip = "203.0.113.32";
    const statuses = await reloads(AUTH_THROTTLE_LIMITS.refreshSession + 1, ip);
    expect(statuses.slice(0, -1).every((status) => status === 200)).toBe(true);
    expect(statuses.at(-1)).toBe(429);

    const other = await refresh((await issueSession(userId, membershipId, ip, "jest")).refreshToken, ip);
    expect(other.status).toBe(200);

    let exhausted = (await issueSession(userId, membershipId, ip, "jest")).refreshToken;
    let last = { status: 200, cookie: exhausted, retryAfter: null as string | null };
    for (let i = 0; i <= AUTH_THROTTLE_LIMITS.refreshSession && last.status === 200; i += 1) {
      last = await refresh(exhausted, ip);
      exhausted = last.cookie;
    }
    expect(last.status).toBe(429);
    expect(Number(last.retryAfter)).toBeGreaterThan(0);
  });
});

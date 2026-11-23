// The #317 incident (2026-11-23): a submitted login is always verified, exactly. A password one character off, a username with a
// leading non-digit, or either sent beside a live session is refused with the one message, and counts towards the same throttle.
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import { AUTH_THROTTLE_LIMITS } from "../../src/modules/auth/auth-throttle.ts";
import { AuthModule } from "../../src/modules/auth/auth.module.ts";
import { hashPassword } from "../../src/modules/auth/password.ts";
import { prisma } from "../../src/prisma/client.ts";
import { injected } from "../../src/prisma/injected.ts";
import { withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestTenant, deleteTestTenant, deleteTestUser } from "./fixtures.ts";

const PASSWORD = "correct-horse-battery-staple";
const REFUSED = { status: 401, body: { message: "Invalid credentials." } };

describe("a submitted login is verified, exactly, every time", () => {
  let app: NestExpressApplication;
  let baseUrl = "";
  let tenantId = "";
  const cleanup: Array<() => Promise<void>> = [];
  let ipCounter = 0;
  const freshIp = () => `203.0.${Math.floor(ipCounter / 250) + 1}.${(ipCounter++ % 250) + 1}`;

  async function account(): Promise<{ userId: string; phone: string }> {
    const userId = randomUUID();
    const phone = `+2011${String(Math.floor(Math.random() * 9e7) + 1e7).slice(0, 8)}`;
    await prisma.user.create({ data: { id: userId, phoneE164: phone, passwordHash: await hashPassword(PASSWORD), fullName: "Login Test", status: "ACTIVE" } });
    cleanup.push(() => deleteTestUser(userId));
    await withTenant(tenantId, actorFor(userId), (tx) => tx.membership.create({ data: injected({ id: randomUUID(), userId, role: "OWNER", status: "ACTIVE" }) }));
    return { userId, phone };
  }
  async function login(identifier: string, password: string, cookie?: string) {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": freshIp(), ...(cookie === undefined ? {} : { cookie: `clinic_os_refresh=${cookie}` }) },
      body: JSON.stringify({ identifier, password }),
    });
    const refresh = (response.headers.getSetCookie?.() ?? []).find((value) => value.startsWith("clinic_os_refresh="))?.split(";")[0]?.split("=")[1];
    return { status: response.status, body: (await response.json().catch(() => ({}))) as Record<string, unknown>, refresh: refresh || undefined };
  }
  const sessions = (userId: string) => prisma.refreshToken.count({ where: { userId } });

  beforeAll(async () => {
    tenantId = await createTestTenant();
    cleanup.push(() => deleteTestTenant(tenantId));
    app = await NestFactory.create<NestExpressApplication>(AuthModule, { logger: false });
    app.set("trust proxy", 1);
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${((app.getHttpServer() as Server).address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    for (const undo of cleanup.reverse()) await undo().catch(() => undefined);
  });

  test("the password is compared exactly: one character more, one less, a space either side or a changed case is refused", async () => {
    const { userId, phone } = await account();
    for (const typed of [`${PASSWORD}x`, PASSWORD.slice(0, -1), `${PASSWORD} `, ` ${PASSWORD}`, PASSWORD.toUpperCase(), "not-the-password"]) {
      expect(await login(phone, typed)).toMatchObject(REFUSED);
    }
    expect(await sessions(userId)).toBe(0);
    expect((await login(phone, PASSWORD)).status).toBe(200);
  });

  test("a username with a leading non-digit is refused with the same message, even with the right password", async () => {
    const { userId, phone } = await account();
    const national = phone.replace("+20", "0");
    for (const typed of [`ب${national}`, `x${national}`, `#${national}`, `${national}ب`, `+ب${phone.slice(1)}`]) {
      expect(await login(typed, PASSWORD)).toMatchObject(REFUSED);
    }
    expect(await sessions(userId)).toBe(0);
  });

  test("a live session is no substitute: a wrong password sent with a valid refresh cookie is refused and issues nothing", async () => {
    const { userId, phone } = await account();
    const first = await login(phone, PASSWORD);
    expect(first.status).toBe(200);
    expect(first.refresh).toBeDefined();
    const wrong = await login(phone, `${PASSWORD}x`, first.refresh);
    expect(wrong).toMatchObject(REFUSED);
    expect(wrong.refresh).toBeUndefined();
    expect(await sessions(userId)).toBe(1);
  });

  test("the near misses count towards the identifier throttle as any wrong password does", async () => {
    const { phone } = await account();
    const statuses: number[] = [];
    for (let attempt = 0; attempt <= AUTH_THROTTLE_LIMITS.identifier; attempt++) statuses.push((await login(phone, `${PASSWORD}x`)).status);
    expect(statuses.slice(0, AUTH_THROTTLE_LIMITS.identifier)).toEqual(Array(AUTH_THROTTLE_LIMITS.identifier).fill(401));
    expect(statuses.at(-1)).toBe(429);
    expect((await login(phone, PASSWORD)).status).toBe(429);
  });
});

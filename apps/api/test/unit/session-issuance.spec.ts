// The #317 incident (2026-11-23): a session is issued in exactly two places, each after a password is verified, and nothing in auth
// reads the environment or a seeded password to decide who is let in. A third issuing site, or a bypass, fails this before it ships.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const SRC = path.resolve(__dirname, "..", "..", "src");
const AUTH = path.join(SRC, "modules", "auth");
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const full = path.join(dir, entry.name);
  if (entry.isDirectory()) return entry.name === "generated" ? [] : files(full);
  return /\.ts$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name) ? [full] : [];
});
const relative = (full: string) => path.relative(SRC, full).replace(/\\/g, "/");

/** The method whose body holds `offset`: from the nearest preceding `async name(` to that offset. */
function enclosing(source: string, offset: number): { name: string; body: string } {
  const before = source.slice(0, offset);
  const starts = [...before.matchAll(/\basync\s+(\w+)\s*\(/g)];
  const last = starts.at(-1);
  return { name: last?.[1] ?? "?", body: last === undefined ? before : source.slice(last.index, offset) };
}

describe("sessions are issued only after a verified password", () => {
  const sites = files(SRC).flatMap((full) => {
    const source = readFileSync(full, "utf8");
    return [...source.matchAll(/\bissueSession\(/g)]
      .filter((match) => !/function\s+$/.test(source.slice(Math.max(0, match.index - 16), match.index)))
      .map((match) => ({ file: relative(full), ...enclosing(source, match.index) }));
  });

  test("exactly two issuing sites: the login and the password change", () => {
    expect(sites.map((site) => `${site.file}#${site.name}`).sort()).toEqual(["modules/auth/auth.controller.ts#changePassword", "modules/auth/auth.controller.ts#login"]);
  });

  test("each verifies the submitted password before it issues, with no other way through", () => {
    const verified = { login: /const user = await verifyCredentials\(identifier, body\.password\);\s*if \(!user\) \{[^}]*throw new UnauthorizedException\(INVALID_CREDENTIALS\);\s*\}/, changePassword: /if \(!\(await verifyPasswordHash\(user\.passwordHash, body\.currentPassword\)\)\)/ };
    for (const site of sites) expect([site.name, verified[site.name as keyof typeof verified].test(site.body)]).toEqual([site.name, true]);
  });

  test("the auth module reads no environment switch and knows no seeded password", () => {
    const offenders = files(AUTH).flatMap((full) => {
      const source = readFileSync(full, "utf8");
      return [/NODE_ENV/, /SEED_PASSWORD/, /dev-only-not-a-real-password/, /\bbypass\w*\s*[=(:]/i]
        .filter((pattern) => pattern.test(source)).map((pattern) => `${relative(full)}: ${pattern}`);
    });
    expect(offenders).toEqual([]);
  });

  test("the scan finds the module it guards, so an empty result is not an empty scan", () => {
    expect(files(AUTH).length).toBeGreaterThan(5);
    expect(sites.length).toBe(2);
  });
});

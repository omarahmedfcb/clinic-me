import { readFileSync } from "node:fs";
import path from "node:path";
import { permissionSummary } from "../../src/common/permissions.ts";
import { NAV_ITEMS, visibleNavItems } from "../../../web/src/features/shell/navigation.ts";

/**
 * The shell's sidebar, checked against the same §8 matrix the server enforces.
 *
 * The sidebar hides sections a role cannot use. **That is a display decision and not access
 * control** — every one of these screens will carry `@RequirePermission()` when it exists, and a
 * user who guesses a URL must be stopped by the server, not by a missing link. What these tests
 * assert is that the *display* follows the matrix rather than a second, hand-kept copy of it.
 */

const WEB_ROOT = path.resolve(__dirname, "..", "..", "..", "web");

describe("sidebar sections follow the permission matrix", () => {
  test("every capability a nav item names is a real capability", () => {
    // A typo would silently hide a section from everyone: `permissions["patients.wirte"]` is
    // undefined, which is not "none", so the item would show for all roles — or, with the opposite
    // typo, never. Either way nothing would fail.
    const summary = permissionSummary("OWNER");
    const unknown = NAV_ITEMS.filter(
      (item) => item.capability !== undefined && !(item.capability in summary),
    ).map((item) => item.capability);
    expect(unknown).toEqual([]);
  });

  test("a receptionist and a doctor do not see the same sidebar", () => {
    // The property the founder asked to see. If these ever match, the sidebar has stopped
    // reflecting the matrix and is decoration.
    const reception = visibleNavItems(permissionSummary("RECEPTIONIST")).map((item) => item.key);
    const doctor = visibleNavItems(permissionSummary("DOCTOR")).map((item) => item.key);
    expect(reception).not.toEqual(doctor);
  });

  test("reception cannot see the clinical section, and the doctor can", () => {
    // CLAUDE.md: clinical content is doctor-only. visits.readContent is the capability that draws
    // that line, and the sidebar must draw it in the same place.
    const reception = visibleNavItems(permissionSummary("RECEPTIONIST")).map((item) => item.key);
    const doctor = visibleNavItems(permissionSummary("DOCTOR")).map((item) => item.key);
    expect(reception).not.toContain("shell.nav.visits");
    expect(doctor).toContain("shell.nav.visits");
  });

  test("reception sees payments and the doctor does not", () => {
    // The line runs both ways: money is reception and admin, not the doctor (§8).
    expect(visibleNavItems(permissionSummary("RECEPTIONIST")).map((i) => i.key)).toContain("shell.nav.payments");
    expect(visibleNavItems(permissionSummary("DOCTOR")).map((i) => i.key)).not.toContain("shell.nav.payments");
  });

  test("only OWNER and ADMIN see clinic settings and users", () => {
    for (const role of ["OWNER", "ADMIN"] as const) {
      const keys = visibleNavItems(permissionSummary(role)).map((item) => item.key);
      expect(keys).toContain("shell.nav.settings");
      expect(keys).toContain("shell.nav.users");
    }
    for (const role of ["DOCTOR", "RECEPTIONIST"] as const) {
      const keys = visibleNavItems(permissionSummary(role)).map((item) => item.key);
      expect(keys).not.toContain("shell.nav.settings");
      expect(keys).not.toContain("shell.nav.users");
    }
  });

  test("every role sees at least one section, so nobody lands on an empty shell", () => {
    for (const role of ["OWNER", "ADMIN", "DOCTOR", "RECEPTIONIST"] as const) {
      expect(visibleNavItems(permissionSummary(role)).length).toBeGreaterThan(1);
    }
  });
});

describe("logout clears the cached locale through the shared helper", () => {
  const session = readFileSync(path.join(WEB_ROOT, "src", "features", "auth", "session.tsx"), "utf8");

  test("it calls clearCachedLocale rather than reimplementing it", () => {
    // D20's shared-workstation case: reception shares one browser profile, so a doctor's English
    // preference must not persist into whoever signs in next. `clearCachedLocale` is the tested
    // path (web-locale.spec.ts); a second implementation here would be a second thing to keep
    // correct, and the one nobody tests.
    expect(session).toContain("clearCachedLocale");
  });

  test("it does not remove the locale key by hand", () => {
    // The specific way this would drift: someone inlines `removeItem("clinic-os.locale")` here,
    // the D20 test still passes because it tests the helper, and the real logout path stops
    // clearing anything the day the key name changes.
    expect(session).not.toMatch(/removeItem\s*\(/);
    expect(session).not.toContain("clinic-os.locale");
  });

  test("the logout path reaches endSession, which is where the clearing happens", () => {
    // Guards the wiring rather than the helper: a logout that revokes the family server-side but
    // never calls endSession would leave the locale cached and the user still in the shell.
    expect(session).toMatch(/logout[\s\S]{0,400}endSession\(\)/);
  });
});

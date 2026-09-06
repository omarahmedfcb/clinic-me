import { readFileSync } from "node:fs";
import path from "node:path";
import { stripComments } from "../../scripts/route-capabilities.ts";

/**
 * The login password field's show/hide control.
 *
 * ## Why it exists
 *
 * Typing a password blind on a phone produces typos, and login is rate limited to ten attempts per
 * fifteen minutes per identifier — so a receptionist can spend three of them on the same mistake and
 * be locked out of a shift she is already late for. The founder's framing: **errors burn the rate
 * limit.**
 *
 * ## Why this reads source instead of rendering — and what it costs
 *
 * The first version of this file **rendered** the component with `react-dom/server`, asserted the
 * markup, and passed locally. It failed on CI, which is the trap `CLAUDE.md` names by number: *"a
 * local environment richer than CI"*, four separate CI failures with that one root cause.
 *
 * The reason is specific and worth writing down. `.github/workflows/ci.yml` runs the API job
 * entirely inside `apps/api` with its own `npm ci`, so **`apps/web/node_modules` does not exist on
 * that runner**. Locally it does, and it holds React 18.3.1 while `apps/api` has 19.2.8
 * transitively — so the render also needed a `moduleNameMapper` pinning both to the web copy, which
 * on CI mapped to a directory that was not there.
 *
 * Rendering properly would mean `react` and `react-dom` as explicit devDependencies of `apps/api`.
 * That is a dependency decision and `CLAUDE.md` says to ask, so it is **flagged rather than taken**,
 * and this file is the weaker test in the meantime.
 *
 * **What that costs, stated plainly rather than glossed:** a source check cannot see the rendered
 * result, so it cannot prove the icon and the input type move together at runtime. It compensates by
 * asserting the *mechanism* — that the type comes from `passwordVisibility(visible)` rather than
 * from a literal — which is the only way that pair can drift. The pure function itself is tested
 * directly below, where the drift would show.
 */

const WEB = path.resolve(__dirname, "..", "..", "..", "web", "src");
const FIELDS = readFileSync(path.join(WEB, "design-system", "fields.tsx"), "utf8");
const LOGIN = readFileSync(path.join(WEB, "features", "auth", "LoginPage.tsx"), "utf8");
const STRINGS = readFileSync(path.join(WEB, "i18n", "strings.ts"), "utf8");

/** Comments stripped, so a doc comment mentioning a class name cannot satisfy an assertion. */
const FIELDS_CODE = stripComments(FIELDS);
const LOGIN_CODE = stripComments(LOGIN);

describe("the password field has a visibility toggle", () => {
  test("the login screen uses PasswordField, not a bare type=password input", () => {
    // The whole feature, at its coarsest: remove the toggle from the login screen and this fails.
    expect(LOGIN_CODE).toContain("<PasswordField");
    expect(LOGIN_CODE).not.toMatch(/<TextInput[^>]*type="password"/s);
  });

  test("the control is a real button, typed so that peeking does not submit the form", () => {
    // `type="button"` is not decoration. The default type inside a form is `submit`, so a toggle
    // without it fires the login request every time somebody peeks -- spending the rate limit this
    // control exists to protect.
    expect(FIELDS_CODE).toMatch(/<button[\s\S]{0,200}type="button"/);
  });

  test("it is keyboard reachable — nothing removes it from the tab order", () => {
    // A <button> is focusable by default; the way this breaks is somebody adding tabIndex={-1} to
    // tidy the tab order, which silently makes the control unusable without a mouse.
    expect(FIELDS_CODE).not.toMatch(/tabIndex=\{-1\}/);
  });

  test("the label is Arabic, flips with the state, and is announced", () => {
    expect(FIELDS_CODE).toContain("aria-label={toggleLabel}");
    expect(FIELDS_CODE).toContain("aria-pressed={visible}");
    expect(LOGIN_CODE).toContain("passwordVisibility(passwordVisible).labelKey");
    expect(STRINGS).toContain('"login.password.show": "إظهار كلمة السر"');
    expect(STRINGS).toContain('"login.password.hide": "إخفاء كلمة السر"');
  });

  test("the input type is derived from the same source as the label, never written twice", () => {
    // **The silent failure this guards.** An icon that flips while the field stays type="password"
    // looks exactly like a working toggle and reveals nothing. It cannot happen while both come out
    // of `passwordVisibility`, which is asserted here and tested for correctness below.
    expect(FIELDS_CODE).toContain("type={passwordVisibility(visible).type}");
  });

  test("toggling cannot clear what has been typed", () => {
    // One <input>, always. A version with two branches -- one per state -- would remount and lose a
    // half-typed password on every peek. There is exactly one input in the component.
    const inputs = FIELDS_CODE.slice(FIELDS_CODE.indexOf("export function PasswordField"));
    const body = inputs.slice(0, inputs.indexOf("export function", 10));
    expect(body.match(/<input/g) ?? []).toHaveLength(1);
  });

  test("the control is positioned with a logical property, never a physical side", () => {
    // Arabic is the default direction, so an icon pinned to the physical end sits on the wrong side
    // of every screen this clinic uses. `web-logical-properties.spec.ts` guards the repo generally;
    // this pins it on the one element whose whole job is to sit at the inline end of a field.
    const button = FIELDS_CODE.slice(FIELDS_CODE.indexOf("aria-label={toggleLabel}"));
    expect(button.slice(0, 600)).toMatch(/\bend-1\b/);
    expect(FIELDS_CODE).toContain("pe-11");
  });
});

describe("passwordVisibility keeps the type and the label in step", () => {
  test("hidden is password + show, visible is text + hide", async () => {
    // The pure half, imported and executed -- no DOM, no React, so it runs identically on CI.
    // Asserted as whole objects so changing one half without the other cannot pass.
    const { passwordVisibility } = (await import(
      "../../../web/src/design-system/visibility.ts"
    )) as typeof import("../../../web/src/design-system/visibility.ts");

    expect(passwordVisibility(false)).toEqual({ type: "password", labelKey: "login.password.show" });
    expect(passwordVisibility(true)).toEqual({ type: "text", labelKey: "login.password.hide" });
  });
});

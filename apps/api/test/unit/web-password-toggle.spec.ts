import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PasswordField, passwordVisibility } from "../../../web/src/design-system/fields.tsx";

/**
 * The login password field's show/hide control, proven from rendered markup.
 *
 * ## Why it exists
 *
 * Typing a password blind on a phone produces typos, and login is rate limited to ten attempts per
 * fifteen minutes per identifier — so a receptionist can spend three of them on the same mistake
 * and be locked out of a shift she is already late for. The founder's framing: **errors burn the
 * rate limit.**
 *
 * ## Why it renders rather than greps
 *
 * Every other `web-*.spec.ts` in this directory reads component source as a string, because Jest
 * here could not load a `.tsx` file at all. A string check would pass on a toggle that is a `<div>`
 * with a click handler, or one pinned to `right-3`, or one that flips the icon and leaves the input
 * `type="password"` — every failure this control can actually have.
 *
 * `react-dom/server`'s `renderToStaticMarkup` gives real markup with no DOM and no new dependency;
 * `jest.config.js` gained a `.tsx` transform for it. What it cannot do is click, which is why
 * `PasswordField` takes `visible` as a prop: rendering both states is how the input type and the
 * label are proven to move together.
 */

const render = (visible: boolean): string =>
  renderToStaticMarkup(
    createElement(PasswordField, {
      label: "كلمة المرور",
      value: "half-typed",
      onChange: () => {},
      visible,
      onToggleVisible: () => {},
      toggleLabel: visible ? "إخفاء كلمة السر" : "إظهار كلمة السر",
    }),
  );

describe("the password field has a working visibility toggle", () => {
  const hidden = render(false);
  const shown = render(true);

  test("there is a toggle at all, and it is a real button", () => {
    // `type="button"` is not decoration. The default type inside a form is `submit`, so a toggle
    // without it fires the login request every time somebody peeks at their password -- which
    // spends the rate limit this control exists to protect.
    expect(hidden).toContain("<button");
    expect(hidden).toContain('type="button"');
  });

  test("it is keyboard reachable — no tabindex removing it from the tab order", () => {
    // A `<button>` is focusable by default; the way this breaks is somebody adding tabindex="-1"
    // to tidy the tab order, which silently makes the control unusable without a mouse.
    expect(hidden).not.toContain('tabindex="-1"');
  });

  test("the Arabic label flips with the state, and says what clicking will do", () => {
    expect(hidden).toContain('aria-label="إظهار كلمة السر"');
    expect(shown).toContain('aria-label="إخفاء كلمة السر"');
    expect(hidden).not.toContain("إخفاء");
    expect(shown).not.toContain("إظهار");
  });

  test("aria-pressed reports the state, so a screen reader is not left guessing", () => {
    expect(hidden).toContain('aria-pressed="false"');
    expect(shown).toContain('aria-pressed="true"');
  });

  test("the input type moves with the label, not just the icon", () => {
    // **The silent failure this file exists for.** An icon that flips while the field stays
    // `type="password"` looks exactly like a working toggle and reveals nothing.
    expect(hidden).toContain('type="password"');
    expect(shown).toContain('type="text"');
    expect(shown).not.toContain('type="password"');
  });

  test("toggling does not clear what has been typed", () => {
    // Both renders carry the same value. A version that remounted the input -- two branches each
    // returning their own <input> -- would lose a half-typed password on every peek.
    expect(hidden).toContain('value="half-typed"');
    expect(shown).toContain('value="half-typed"');
  });

  test("the control is positioned with a logical property, never `right`", () => {
    // Arabic is the default direction, so a `right-*` icon sits on the wrong side of every screen
    // this clinic uses. `web-logical-properties.spec.ts` guards the repo generally; this asserts it
    // on the one element whose whole job is to sit at the inline end of a field.
    expect(hidden).toMatch(/class="[^"]*\bend-1\b/);
    expect(hidden).not.toMatch(/class="[^"]*\bright-/);
    expect(hidden).not.toMatch(/class="[^"]*\bleft-/);
    // And the input leaves room for it with logical padding.
    expect(hidden).toMatch(/class="[^"]*\bpe-11\b/);
  });
});

describe("passwordVisibility keeps the type and the label in step", () => {
  test("hidden is password + show, visible is text + hide", () => {
    // Asserted as whole objects so a change to one half without the other cannot pass.
    expect(passwordVisibility(false)).toEqual({ type: "password", labelKey: "login.password.show" });
    expect(passwordVisibility(true)).toEqual({ type: "text", labelKey: "login.password.hide" });
  });
});

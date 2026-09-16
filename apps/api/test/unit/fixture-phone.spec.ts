/**
 * The fixture phone generator, and the hazard it exists to close.
 *
 * Both login controllers resolve `normalisePhone(identifier, loginCountry()) ?? identifier`, so a
 * stored phone the normaliser rewrites is a user who cannot log in. The third test pins the exact
 * shape that caused it — kept permanently, because the fix is invisible without the failure it
 * replaces.
 */

import { generateFixturePhone } from "../fixture-phone.ts";
import { loginCountry, normalisePhone } from "../../src/modules/auth/phone.ts";

const SAMPLES = 1000;

describe("fixture phone numbers", () => {
  test("1,000 generated phones all round-trip through the login's own normaliser", () => {
    const offenders: { phone: string; normalised: string | null }[] = [];

    for (let index = 0; index < SAMPLES; index += 1) {
      const phone = generateFixturePhone();
      const normalised = normalisePhone(phone, loginCountry());
      if (normalised !== phone) offenders.push({ phone, normalised: normalised ?? null });
    }

    expect(offenders).toEqual([]);
  });

  test("1,000 generated phones are unique", () => {
    const seen = new Set<string>();
    for (let index = 0; index < SAMPLES; index += 1) seen.add(generateFixturePhone());
    expect(seen.size).toBe(SAMPLES);
  });

  test("the shape this replaces does NOT round-trip — 2026-09-16, one suite run in five", () => {
    // `+2010` + the first eight hex characters of a UUID. libphonenumber parses the numeric prefix
    // and discards the trailing letters, so the login looked up a number that was never stored.
    const stored = "+2010128538ff";
    expect(normalisePhone(stored, loginCountry())).toBe("+2010128538");
    expect(normalisePhone(stored, loginCountry())).not.toBe(stored);
  });

  test("a hex suffix the parser rejects outright was always harmless", () => {
    // The other 95% of the old generator's output: unparseable, so the controller fell back to the
    // raw string and the lookup matched. Only the truncating minority ever failed.
    expect(normalisePhone("+2010a1b2c3d4", loginCountry())).toBeNull();
  });
});

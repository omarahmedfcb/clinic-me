import { DEFAULT_LOCALE, type Locale } from "./locale.ts";

/**
 * Number and currency formatting. Split out of the old flat `ar.ts` when `t()` replaced it.
 *
 * The `Intl` locale is derived from the interface language rather than hardcoded to `ar-EG`: an
 * English interface showing Arabic-Egyptian number formatting is the kind of half-switched result
 * that makes a language toggle look broken. `en-EG` rather than `en`, because the regional half is
 * what governs date order and grouping, and the clinic is in Egypt whichever language staff read.
 */
const INTL_LOCALE: Record<Locale, string> = { ar: "ar-EG", en: "en-EG" };

/**
 * The `Intl` locale for an interface language, for the screens that build their own formatters.
 *
 * Exported because the alternative is what actually happened: three screens hardcoded `ar-EG`
 * independently, and the notification panel rendered Arabic-Indic timestamps inside the English
 * interface -- the exact half-switched result the note above exists to prevent.
 */
export function intlLocale(locale: Locale): string {
  return INTL_LOCALE[locale];
}

/**
 * Formats integer minor units as a currency amount.
 *
 * The currency code is a parameter because it lives in `tenants.currency` — there is deliberately
 * no hardcoded "EGP" in this codebase. Latin digits are used because that is what Egyptian clinics
 * read in software, and `.numeric` keeps the amount left-to-right inside Arabic text.
 *
 * **A major unit is not always 100 minor units.** KWD, BHD and JOD are three-decimal currencies;
 * JPY has no minor unit at all. Dividing by a hardcoded 100 would render every Kuwaiti amount ten
 * times too large. The exponent is therefore read from the currency itself rather than assumed.
 *
 * Storage stays integer (CLAUDE.md: money is never a float); the division happens here, at the
 * last possible moment, purely for display. It is exact for every value this system can hold: for
 * any integer below 2^53, the double nearest `n / 10^k` rounds back to `n` at `k` fraction digits,
 * which is what `Intl` then formats to.
 */
export function formatMinor(amountMinor: number, currency: string, locale: Locale = DEFAULT_LOCALE): string {
  const format = new Intl.NumberFormat(INTL_LOCALE[locale], {
    style: "currency",
    currency,
    numberingSystem: "latn",
  });

  // For `style: "currency"` the spec resolves this from the currency's own minor-unit exponent, so
  // the fallback is unreachable. It exists only because the type is optional across all styles; 2
  // is the most common exponent and the least surprising thing to fall back to.
  const exponent = format.resolvedOptions().minimumFractionDigits ?? 2;

  return format.format(amountMinor / 10 ** exponent);
}

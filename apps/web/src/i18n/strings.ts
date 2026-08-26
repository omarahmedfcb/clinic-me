import { DEFAULT_LOCALE, type Locale } from "./locale.ts";

/**
 * The string catalogue and the `t()` lookup (SCHEMA-DECISIONS.md D20).
 *
 * ## Arabic is the catalogue, not a translation of one
 *
 * `ar` is complete and `en` is empty. That is the agreed shape: the plumbing is what is expensive
 * to retrofit, the translations are not, and shipping an English catalogue nobody has reviewed
 * would be worse than shipping none — a half-translated interface reads as broken in a way that an
 * untranslated one does not.
 *
 * ## A missing string falls back to its key, visibly
 *
 * `t("nav.patients")` in English returns `nav.patients`. It does **not** fall back to the Arabic,
 * and that is deliberate: an Arabic string appearing inside an otherwise-English page looks like a
 * rendering bug and gets reported as one, while a dotted key is unmistakably "nobody has written
 * this yet". The failure should be legible to whoever sees it.
 *
 * Keys are dotted and grouped by surface. `TranslationKey` is derived from the Arabic catalogue,
 * so `t()` cannot be called with a key that does not exist — a typo is a compile error, not a
 * string that renders as itself in production.
 */

const AR = {
  "appointment.status.BOOKED": "محجوز",
  "appointment.status.CONFIRMED": "مؤكد",
  "appointment.status.ARRIVED": "وصل",
  "appointment.status.WAITING": "في الانتظار",
  "appointment.status.IN_CONSULTATION": "في الكشف",
  "appointment.status.COMPLETED": "مكتمل",
  "appointment.status.CANCELLED": "ملغي",
  "appointment.status.NO_SHOW": "لم يحضر",

  "common.close": "إغلاق",
  "common.cancel": "إلغاء",
  "common.confirm": "تأكيد",
  "common.loading": "جارٍ التحميل",
  "common.search": "بحث",
  "common.required": "مطلوب",
} as const satisfies Record<string, string>;

export type TranslationKey = keyof typeof AR;

/**
 * Catalogues by locale. `en` is intentionally empty — see the note above. Typed as a partial map so
 * that adding an English string later is an ordinary edit rather than a change of shape.
 */
const CATALOGUES: Record<Locale, Partial<Record<TranslationKey, string>>> = {
  ar: AR,
  en: {},
};

/**
 * Looks up a string for a locale, falling back to the key itself.
 *
 * There is deliberately no fallback *through* Arabic: a missing English string renders as
 * `nav.patients`, not as Arabic text inside an English page.
 */
export function translate(locale: Locale, key: TranslationKey): string {
  return CATALOGUES[locale][key] ?? key;
}

/**
 * Binds a locale, giving the `t()` the components call. The React context that supplies this
 * arrives with the authenticated shell; until then callers bind it explicitly.
 */
export function translatorFor(locale: Locale): (key: TranslationKey) => string {
  return (key) => translate(locale, key);
}

/** The Arabic translator, for code that runs before a locale has been resolved. */
export const t = translatorFor(DEFAULT_LOCALE);

/**
 * Which keys a locale is missing. Used by the catalogue-completeness test, and the honest way to
 * answer "how translated is the English interface" — currently: not at all, by decision.
 */
export function missingKeys(locale: Locale): TranslationKey[] {
  const catalogue = CATALOGUES[locale];
  return (Object.keys(AR) as TranslationKey[]).filter((key) => catalogue[key] === undefined);
}

export const ALL_TRANSLATION_KEYS = Object.keys(AR) as readonly TranslationKey[];

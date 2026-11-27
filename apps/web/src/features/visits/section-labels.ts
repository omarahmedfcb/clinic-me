// Ruled 2026-11-26: a specialty section speaks the screen's language alone (Arabic on an Arabic screen, English on an English one, never both),
// and is named after what it holds; a code without a name of its own is «فحص» with the specialty. The printed sheet stays English.
import type { Locale } from "../../i18n/locale.ts";
import { ALL_TRANSLATION_KEYS, translatorFor, type TranslationKey } from "../../i18n/strings.ts";
import type { SectionField } from "./sections-api.ts";

export interface Speech { t: (key: TranslationKey) => string; locale: Locale }
export const ENGLISH: Speech = { t: translatorFor("en"), locale: "en" };

export function fieldLabel(field: Pick<SectionField, "label" | "labelAr" | "unit">, speech: Speech, withUnit = false): string {
  const name = speech.locale === "ar" && typeof field.labelAr === "string" && field.labelAr !== "" ? field.labelAr : field.label;
  return withUnit && field.unit !== undefined ? `${name} (${field.unit})` : name;
}

export function choiceLabel(field: Pick<SectionField, "choices" | "choicesAr">, choice: string, speech: Speech): string {
  if (speech.locale !== "ar") return choice;
  return field.choicesAr?.[field.choices?.indexOf(choice) ?? -1] ?? choice;
}

export const yesNoLabel = (value: boolean, speech: Speech): string => speech.t(value ? "sections.yes" : "sections.no");

export function sectionTitle(code: string, t: Speech["t"]): string {
  const own = `sections.title.${code}`;
  if ((ALL_TRANSLATION_KEYS as readonly string[]).includes(own)) return t(own as TranslationKey);
  return t("sections.title.other").replace("{name}", t(`specialty.${code}` as TranslationKey));
}

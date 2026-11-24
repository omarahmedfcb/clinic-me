// ATTENDANCE-DESIGN v2 §5: how a day reads on the grid: one letter in its design-token tone, Latin digits, the clinic's zone, and hours
// as decimals of an hour. The letters and their tones are written once, here.
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { formatDate, formatTime, NUMERIC_DATE } from "../../i18n/time.ts";
import type { Letter } from "./attendance-api.ts";

export const LETTER_TONE: Record<Letter, string> = {
  P: "bg-success-soft text-success", A: "bg-danger-soft text-danger", L: "bg-warning-soft text-warning", R: "bg-surface-sunken text-ink-muted",
  H: "bg-primary-soft text-primary", V: "bg-info-soft text-info", "": "",
};
export const LETTERS: readonly Exclude<Letter, "">[] = ["P", "A", "L", "R", "H", "V"];

export function useDayText() {
  const { t, locale } = useLocale();
  return {
    date: (date: string) => formatDate(date, locale, { weekday: "short", ...NUMERIC_DATE }),
    time: (at: string) => formatTime(at, locale),
    letter: (letter: Letter) => (letter === "" ? "" : t(`attendance.letter.${letter}` as TranslationKey)),
    mark: (kind: string) => t(`attendance.mark.${kind}` as TranslationKey),
    state: (state: string) => t(`attendance.state.${state}` as TranslationKey),
    hours: (minutes: number) => (minutes === 0 ? "" : (Math.round((minutes / 60) * 100) / 100).toString()),
  };
}

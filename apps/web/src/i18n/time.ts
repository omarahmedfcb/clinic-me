// The one formatter for a time shown on screen: 12-hour, ص/م or AM/PM by the interface locale (never the device). Arabic sits in an
// RTL isolate so it reads in order inside `.numeric`. Printed clinical sheets keep print-english's 24-hour printedTime (D45).
import { intlLocale } from "./format.ts";
import type { Locale } from "./locale.ts";

export interface TimeFormatter { format: (instant: Date | string | number) => string }

const PERIOD: Record<Locale, readonly [string, string]> = { ar: ["ص", "م"], en: ["AM", "PM"] };
const ISOLATE: Record<Locale, (text: string) => string> = { ar: (text) => `⁧${text}⁩`, en: (text) => text };

export function formatClock(hhmm: string, locale: Locale): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(hhmm);
  if (match === null) return hhmm;
  const hour = Number(match[1]) % 24;
  const [am, pm] = PERIOD[locale];
  return ISOLATE[locale](`${hour % 12 === 0 ? 12 : hour % 12}:${match[2]} ${hour < 12 ? am : pm}`);
}

export function timeFormatter(locale: Locale, options: { timeZone?: string } = {}): TimeFormatter {
  const parts = new Intl.DateTimeFormat("en-US-u-nu-latn", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: options.timeZone });
  return {
    format: (instant) => {
      const date = new Date(instant);
      if (Number.isNaN(date.getTime())) return "";
      const read = parts.formatToParts(date);
      const value = (type: string) => read.find((part) => part.type === type)?.value ?? "00";
      return formatClock(`${value("hour")}:${value("minute")}`, locale);
    },
  };
}

export const formatTime = (instant: Date | string | number, locale: Locale, timeZone?: string): string =>
  timeFormatter(locale, { timeZone }).format(instant);

export function dateTimeFormatter(
  locale: Locale,
  options: { timeZone?: string; date?: Intl.DateTimeFormatOptions } = {},
): TimeFormatter {
  const date = new Intl.DateTimeFormat(intlLocale(locale), { ...(options.date ?? { dateStyle: "medium" }), timeZone: options.timeZone });
  const time = timeFormatter(locale, { timeZone: options.timeZone });
  return {
    format: (instant) => {
      const at = new Date(instant);
      if (Number.isNaN(at.getTime())) return "";
      return `${date.format(at)}${locale === "ar" ? "، " : ", "}${time.format(at)}`;
    },
  };
}

export const formatDateTime = (instant: Date | string | number, locale: Locale, timeZone?: string): string =>
  dateTimeFormatter(locale, { timeZone }).format(instant);

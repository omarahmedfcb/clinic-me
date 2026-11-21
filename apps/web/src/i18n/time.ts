// The one formatter for a time shown on screen: 12-hour, ص/م or AM/PM by the interface locale, in the clinic's zone unless told otherwise (never the device's). Arabic sits in an
// RTL isolate so it reads in order inside `.numeric`. Printed clinical sheets keep print-english's 24-hour printedTime (D45).
import { DISPLAY_TIME_ZONE } from "../lib/clinic-time-zone.ts";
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
  const timeZone = options.timeZone ?? DISPLAY_TIME_ZONE;
  const parts = new Intl.DateTimeFormat("en-US-u-nu-latn", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone });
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

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/;

export function dateFormatter(
  locale: Locale,
  options: { timeZone?: string; date?: Intl.DateTimeFormatOptions } = {},
): TimeFormatter {
  const shape = options.date ?? { year: "numeric", month: "short", day: "numeric" };
  const instant = new Intl.DateTimeFormat(intlLocale(locale), { ...shape, timeZone: options.timeZone ?? DISPLAY_TIME_ZONE });
  const calendar = new Intl.DateTimeFormat(intlLocale(locale), { ...shape, timeZone: "UTC" });
  return {
    format: (value) => {
      const at = new Date(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
      if (Number.isNaN(at.getTime())) return "";
      return ISOLATE[locale]((typeof value === "string" && CALENDAR_DATE.test(value) ? calendar : instant).format(at));
    },
  };
}

export const NUMERIC_DATE: Intl.DateTimeFormatOptions = { year: "numeric", month: "numeric", day: "numeric" };

export const formatDate = (value: Date | string | number, locale: Locale, date?: Intl.DateTimeFormatOptions): string =>
  dateFormatter(locale, { date }).format(value);

export function dateTimeFormatter(
  locale: Locale,
  options: { timeZone?: string; date?: Intl.DateTimeFormatOptions } = {},
): TimeFormatter {
  const timeZone = options.timeZone ?? DISPLAY_TIME_ZONE;
  const date = new Intl.DateTimeFormat(intlLocale(locale), { ...(options.date ?? { dateStyle: "medium" }), timeZone });
  const time = timeFormatter(locale, { timeZone });
  return {
    format: (instant) => {
      const at = new Date(instant);
      if (Number.isNaN(at.getTime())) return "";
      if (locale === "en") return `${date.format(at)}, ${time.format(at)}`;
      return ISOLATE.ar(`${ISOLATE.ar(date.format(at))}، ${time.format(at)}`);
    },
  };
}

export const formatDateTime = (instant: Date | string | number, locale: Locale, timeZone?: string): string =>
  dateTimeFormatter(locale, { timeZone }).format(instant);

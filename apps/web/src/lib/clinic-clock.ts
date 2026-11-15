// The clinic's own calendar: "today", an instant's date, month and hour, and the zone's offset, all read in DISPLAY_TIME_ZONE.
// Never the device's zone, never UTC's date: between 00:00 and 02:00 in Cairo the UTC date is still yesterday.
import { DISPLAY_TIME_ZONE } from "./clinic-time-zone.ts";

type Instant = Date | number | string;

const PARTS = new Map<string, Intl.DateTimeFormat>();
function partsIn(zone: string): Intl.DateTimeFormat {
  let format = PARTS.get(zone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-US-u-nu-latn", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    PARTS.set(zone, format);
  }
  return format;
}

export interface ClinicMoment { year: number; month: number; day: number; hour: number; minute: number }

export function clinicMoment(instant: Instant = new Date(), zone: string = DISPLAY_TIME_ZONE): ClinicMoment {
  const parts = partsIn(zone).formatToParts(new Date(instant));
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? Number.NaN);
  return { year: read("year"), month: read("month"), day: read("day"), hour: read("hour") % 24, minute: read("minute") };
}

const pad = (n: number) => String(n).padStart(2, "0");

export function clinicDate(instant: Instant = new Date(), zone: string = DISPLAY_TIME_ZONE): string {
  const { year, month, day } = clinicMoment(instant, zone);
  return `${year}-${pad(month)}-${pad(day)}`;
}

export const clinicToday = (now: Instant = new Date()): string => clinicDate(now);

export function clinicMonth(instant: Instant = new Date()): string {
  const { year, month } = clinicMoment(instant);
  return `${year}-${pad(month)}`;
}

export const clinicHour = (instant: Instant = new Date()): number => clinicMoment(instant).hour;

export function clinicOffsetMinutes(instant: Instant = new Date(), zone: string = DISPLAY_TIME_ZONE): number {
  const at = new Date(instant);
  const { year, month, day, hour, minute } = clinicMoment(at, zone);
  const asUtc = Date.UTC(year, month - 1, day, hour, minute);
  return Math.round((asUtc - (at.getTime() - at.getUTCSeconds() * 1000 - at.getUTCMilliseconds())) / 60_000);
}

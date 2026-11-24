// ATTENDANCE-DESIGN v2: three staff with no login on a 09:00-17:00 shift, the default branch's point and 6-day week, links bound to seed
// devices, last month and this one worked from the reference date (never the clock) with some lateness, overtime and face flags, and requests.
import { createHash } from "node:crypto";
import { uuidv7 } from "uuidv7";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, type TransactionClient, withTenant } from "../../src/prisma/with-tenant.ts";
import type { ClinicBlueprint } from "./blueprint.ts";
import type { SeededStaff } from "./seed-staff.ts";
import { dateOnly, zonedWallClockToUtc } from "./zoned-time.ts";

const POINTS: Record<string, { latitude: number; longitude: number }> = {
  "nile-family-clinic": { latitude: 30.0444, longitude: 31.2357 },
  "shifa-derm-center": { latitude: 30.0131, longitude: 31.2089 },
};
const STAFF = [
  { fullName: "منى سعيد", whatsapp: "+201100000101" },
  { fullName: "هالة إبراهيم", whatsapp: "+201100000102" },
  { fullName: "سامي عادل", whatsapp: "+201100000103" },
];
const REST_WEEKDAY = 5;
const seedHash = (value: string) => createHash("sha256").update(value).digest("hex");

function clinicDay(instant: Date, timeZone: string): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US-u-nu-latn", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(instant);
  const read = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return { year: read("year"), month: read("month"), day: read("day") };
}
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

export async function seedAttendance(clinic: ClinicBlueprint, staff: SeededStaff, actor: ActorContext, referenceDate: Date): Promise<{ staff: number; sessions: number; requests: number }> {
  const point = POINTS[clinic.slug] ?? { latitude: 30.0444, longitude: 31.2357 };
  const tz = clinic.timezone;
  const today = clinicDay(referenceDate, tz);
  const previous = today.month === 1 ? { year: today.year - 1, month: 12 } : { year: today.year, month: today.month - 1 };
  const owner = staff.userIdByKey.get("owner")!;

  return withTenant(staff.tenantId, actor, async (tx) => {
    await tx.branch.update({ where: { id: staff.branchId }, data: { attendanceLatitude: point.latitude, attendanceLongitude: point.longitude, attendanceRadiusM: 200,
      attendanceWeekDays: 6, attendanceClosedWeekdays: [REST_WEEKDAY] } });
    const people: { id: string; linkId: string }[] = [];
    for (const [index, person] of STAFF.entries()) {
      const id = uuidv7();
      const linkId = uuidv7();
      await tx.staffMember.create({ data: injected({ id, branchId: staff.branchId, fullName: person.fullName, whatsappE164: person.whatsapp, shiftStart: new Date("1970-01-01T09:00:00Z"),
        shiftEnd: new Date("1970-01-01T17:00:00Z"), restWeekday: REST_WEEKDAY }) });
      await tx.staffLink.create({ data: injected({ id: linkId, staffMemberId: id, tokenHash: seedHash(`${staff.tenantId}:${index}:token`), issuedByUserId: owner,
        deviceHash: seedHash(`${staff.tenantId}:${index}:device`), boundAt: referenceDate }) });
      people.push({ id, linkId });
    }

    let sessions = 0;
    const work = async (person: (typeof people)[number], index: number, y: number, m: number, d: number) => {
      const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      if (weekday === REST_WEEKDAY || (d + index * 5) % 11 === 3) return;
      const late = (d + index) % 9 === 0 ? 20 : 0;
      const overtime = (d + index) % 7 === 4 ? 90 : 0;
      const mismatch = (d + index * 3) % 13 === 6;
      const at = (h: number, min: number) => zonedWallClockToUtc(y, m, d, h, min, tz);
      await session(tx, { staffMemberId: person.id, linkId: person.linkId, branchId: staff.branchId, clinicDate: dateOnly(y, m, d), inAt: at(9, late),
        outAt: at(17 + Math.floor(overtime / 60), overtime % 60), point, mismatch });
      sessions += 1;
    };
    for (const [index, person] of people.entries()) {
      for (let d = 1; d <= daysIn(previous.year, previous.month); d++) await work(person, index, previous.year, previous.month, d);
      for (let d = 1; d < today.day; d++) await work(person, index, today.year, today.month, d);
    }
    await tx.attendanceMark.create({ data: injected({ id: uuidv7(), staffMemberId: null, branchId: staff.branchId, clinicDate: dateOnly(previous.year, previous.month, 6), kind: "HOLIDAY",
      markedByUserId: owner }) });

    const ask = (person: number, kind: "LEAVE" | "LATE", y: number, m: number, d: number, note: string) => {
      const id = uuidv7();
      return tx.attendanceRequest.create({ data: injected({ id, staffMemberId: people[person]!.id, branchId: staff.branchId, kind, clinicDate: dateOnly(y, m, d),
        expectedTime: kind === "LATE" ? new Date("1970-01-01T10:30:00Z") : null, note }) }).then(() => id);
    };
    const next = new Date(Date.UTC(today.year, today.month - 1, today.day + 3));
    await ask(0, "LEAVE", next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), "ظرف عائلي");
    await ask(1, "LATE", next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), "موعد عند الطبيب");
    const approved = await ask(2, "LEAVE", previous.year, previous.month, 10, "سفر");
    const markId = uuidv7();
    await tx.attendanceMark.create({ data: injected({ id: markId, staffMemberId: people[2]!.id, branchId: staff.branchId, clinicDate: dateOnly(previous.year, previous.month, 10), kind: "STATE",
      dayState: "LEAVE", requestId: approved, markedByUserId: owner }) });
    await tx.attendanceRequestDecision.create({ data: injected({ id: uuidv7(), requestId: approved, decision: "APPROVED", markId, decidedByUserId: owner }) });
    const rejected = await ask(1, "LEAVE", previous.year, previous.month, 20, "مناسبة");
    await tx.attendanceRequestDecision.create({ data: injected({ id: uuidv7(), requestId: rejected, decision: "REJECTED", note: "ضغط عمل في هذا اليوم", decidedByUserId: owner }) });
    return { staff: people.length, sessions, requests: 4 };
  });
}

async function session(tx: TransactionClient, row: { staffMemberId: string; linkId: string; branchId: string; clinicDate: Date; inAt: Date; outAt: Date;
  point: { latitude: number; longitude: number }; mismatch: boolean }): Promise<void> {
  const actor = (await tx.$queryRaw<{ id: string }[]>`SELECT system_actor_id()::text AS id`)[0]!.id;
  const agent = "Mozilla/5.0 (Linux; Android 14) seed";
  const end = { latitude: row.point.latitude + 0.0004, longitude: row.point.longitude + 0.0003, accuracyM: 18, distanceM: 52, ip: "192.0.2.10", userAgent: agent };
  await tx.attendanceSession.create({ data: injected({ id: uuidv7(), staffMemberId: row.staffMemberId, branchId: row.branchId, clinicDate: row.clinicDate, checkedInAt: row.inAt,
    checkedOutAt: row.outAt, inMode: "LINK", inActorUserId: actor, inLinkId: row.linkId, inLatitude: end.latitude, inLongitude: end.longitude, inAccuracyM: end.accuracyM,
    inDistanceM: end.distanceM, inFaceMatch: row.mismatch ? "MISMATCH" : "MATCHED", inFaceDistance: row.mismatch ? 0.71 : 0.32, inIp: end.ip, inUserAgent: agent,
    outMode: "LINK", outActorUserId: actor, outLinkId: row.linkId, outLatitude: end.latitude, outLongitude: end.longitude, outAccuracyM: end.accuracyM, outDistanceM: end.distanceM,
    outFaceMatch: "MATCHED", outFaceDistance: 0.29, outIp: end.ip, outUserAgent: agent }) });
}

// SCHEDULE-DESIGN §3.2: a doctor's daily cap per service, branch and weekday, counted over the clinic's own day (live bookings only,
// pending ones included). Who books decides the outcome: the patient-facing bot is refused, the desk books pending, the doctor is free.
import type { TransactionClient } from "../../prisma/with-tenant.ts";
import { doctorIdForMembership } from "../clinical/clinical.access.ts";
import type { CallerContext } from "./appointments.service.ts";
import { addDays, calendarDayIn, instantsForLocal, weekdayOf } from "./domain/zoned-time.ts";

export type CapVerdict = "FREE" | "PENDING" | "REFUSED";

export function capVerdict(input: { cap: number | null; live: number; byOwnDoctor: boolean; patientFacing: boolean }): CapVerdict {
  if (input.cap === null || input.live < input.cap || input.byOwnDoctor) return "FREE";
  return input.patientFacing ? "REFUSED" : "PENDING";
}

const NOT_LIVE = ["CANCELLED", "NO_SHOW"] as const;

function dayBounds(date: string, timeZone: string): { start: Date; end: Date } {
  const start = instantsForLocal(date, 0, timeZone)[0] ?? new Date(`${date}T00:00:00Z`);
  const end = instantsForLocal(addDays(date, 1), 0, timeZone)[0] ?? new Date(start.getTime() + 86_400_000);
  return { start, end };
}

export async function capState(
  tx: TransactionClient,
  key: { doctorId: string; branchId: string; serviceId: string; date: string; timeZone: string; excludeId?: string },
): Promise<{ cap: number | null; live: number }> {
  const row = await tx.doctorServiceCap.findFirst({
    where: { doctorId: key.doctorId, branchId: key.branchId, serviceId: key.serviceId, weekday: weekdayOf(key.date) },
    select: { cap: true },
  });
  if (row === null) return { cap: null, live: 0 };
  const { start, end } = dayBounds(key.date, key.timeZone);
  const live = await tx.appointment.count({
    where: {
      doctorId: key.doctorId, branchId: key.branchId, serviceId: key.serviceId,
      status: { notIn: [...NOT_LIVE] }, scheduledStart: { gte: start, lt: end },
      ...(key.excludeId === undefined ? {} : { id: { not: key.excludeId } }),
    },
  });
  return { cap: row.cap, live };
}

export async function decideCap(
  tx: TransactionClient,
  caller: CallerContext,
  booking: { doctorId: string; branchId: string; serviceId: string; start: Date; timeZone: string; excludeId?: string },
): Promise<{ verdict: CapVerdict; cap: number | null; live: number; date: string }> {
  const date = calendarDayIn(booking.start, booking.timeZone);
  const scope = `cap:${caller.tenantId}:${booking.doctorId}:${booking.branchId}:${date}:${booking.serviceId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${scope}, 0))`;
  const state = await capState(tx, { ...booking, date });
  if (state.cap === null) return { verdict: "FREE", ...state, date };
  const ownDoctorId = caller.role === "AI_AGENT" ? null : await doctorIdForMembership(tx, caller.membershipId);
  const verdict = capVerdict({ ...state, byOwnDoctor: ownDoctorId === booking.doctorId, patientFacing: caller.role === "AI_AGENT" });
  return { verdict, ...state, date };
}

export interface ServiceDayCap {
  branchId: string;
  serviceId: string;
  serviceNameAr: string;
  serviceNameEn: string;
  cap: number;
  live: number;
  remaining: number;
}

export async function serviceCapsForDay(
  tx: TransactionClient,
  key: { doctorId: string; date: string; timeZone: string; branchIds: readonly string[] | null },
): Promise<ServiceDayCap[]> {
  const rows = await tx.doctorServiceCap.findMany({
    where: { doctorId: key.doctorId, weekday: weekdayOf(key.date), ...(key.branchIds === null ? {} : { branchId: { in: [...key.branchIds] } }) },
    select: { branchId: true, serviceId: true, cap: true, service: { select: { nameAr: true, nameEn: true, isActive: true } } },
    orderBy: [{ branchId: "asc" }, { serviceId: "asc" }],
  });
  const active = rows.filter((row) => row.service.isActive);
  if (active.length === 0) return [];
  const { start, end } = dayBounds(key.date, key.timeZone);
  const counts = await tx.appointment.groupBy({
    by: ["branchId", "serviceId"],
    where: {
      doctorId: key.doctorId, status: { notIn: [...NOT_LIVE] }, scheduledStart: { gte: start, lt: end },
      serviceId: { in: active.map((row) => row.serviceId) },
    },
    _count: { _all: true },
  });
  const liveOf = (branchId: string, serviceId: string) =>
    counts.find((count) => count.branchId === branchId && count.serviceId === serviceId)?._count._all ?? 0;
  return active.map((row) => {
    const live = liveOf(row.branchId, row.serviceId);
    return {
      branchId: row.branchId, serviceId: row.serviceId, serviceNameAr: row.service.nameAr, serviceNameEn: row.service.nameEn,
      cap: row.cap, live, remaining: Math.max(0, row.cap - live),
    };
  });
}

export async function nextDaysWithRoom(
  tx: TransactionClient,
  key: { doctorId: string; branchId: string; serviceId: string; after: string; timeZone: string; horizon: number; limit: number },
): Promise<string[]> {
  {
    const worked = await tx.scheduleTemplate.findMany({
      where: { doctorId: key.doctorId, branchId: key.branchId },
      select: { weekday: true, validFrom: true, validTo: true },
    });
    const found: string[] = [];
    for (let offset = 1; offset <= key.horizon && found.length < key.limit; offset += 1) {
      const date = addDays(key.after, offset);
      const works = worked.some((template) => template.weekday === weekdayOf(date)
        && template.validFrom.toISOString().slice(0, 10) <= date
        && (template.validTo === null || template.validTo.toISOString().slice(0, 10) >= date));
      if (!works) continue;
      const blocked = await tx.scheduleException.findFirst({
        where: {
          type: { in: ["BLOCKED", "HOLIDAY"] }, startTime: null, date: new Date(`${date}T00:00:00Z`),
          OR: [{ doctorId: key.doctorId }, { doctorId: null }],
        },
        select: { id: true },
      });
      if (blocked !== null) continue;
      const state = await capState(tx, { doctorId: key.doctorId, branchId: key.branchId, serviceId: key.serviceId, date, timeZone: key.timeZone });
      if (state.cap === null || state.live < state.cap) found.push(date);
    }
    return found;
  }
}

// SCHEDULE-DESIGN: the vaccination story's doctor gets a cap one below today's live bookings of her most-booked service, today's latest
// of them pending; and reception asks to transfer a colleague's checked-in patient to her, so her decisions list holds both kinds.
import { uuidv7 } from "uuidv7";
import { recordNotification } from "../../src/modules/notifications/notifications.service.ts";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withTenant } from "../../src/prisma/with-tenant.ts";
import type { ClinicBlueprint } from "./blueprint.ts";
import type { SeededStaff } from "./seed-staff.ts";
import { zonedWallClockToUtc } from "./zoned-time.ts";

export async function seedCapStory(clinic: ClinicBlueprint, staff: SeededStaff, actor: ActorContext, referenceDate: Date): Promise<void> {
  const story = clinic.vaccinationStory;
  if (story === undefined) return;
  const doctorId = staff.doctorIdByKey.get(story.doctorKey);
  if (doctorId === undefined) return;
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: clinic.timezone, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(referenceDate).split("-").map(Number) as [number, number, number];
  const start = zonedWallClockToUtc(y, m, d, 0, 0, clinic.timezone);
  const end = new Date(start.getTime() + 86_400_000);

  await withTenant(staff.tenantId, actor, async (tx) => {
    const today = await tx.appointment.findMany({
      where: { doctorId, branchId: staff.branchId, scheduledStart: { gte: start, lt: end }, status: { notIn: ["CANCELLED", "NO_SHOW"] } },
      select: { id: true, serviceId: true, status: true, scheduledStart: true },
      orderBy: [{ scheduledStart: "asc" }, { id: "asc" }],
    });
    const byService = new Map<string, typeof today>();
    for (const row of today) byService.set(row.serviceId, [...(byService.get(row.serviceId) ?? []), row]);
    const [serviceId, rows] = [...byService].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0] ?? [];
    if (serviceId === undefined || rows === undefined || rows.length < 2) return;

    const weekdays = await tx.scheduleTemplate.findMany({ where: { doctorId, branchId: staff.branchId }, select: { weekday: true }, distinct: ["weekday"] });
    await tx.doctorServiceCap.createMany({
      data: weekdays.map(({ weekday }) => injected({ id: uuidv7(), doctorId, branchId: staff.branchId, weekday, serviceId, cap: rows.length - 1 })),
    });
    const waiting = [...rows].reverse().find((row) => row.status === "BOOKED" || row.status === "CONFIRMED");
    if (waiting !== undefined) await tx.appointment.update({ where: { id: waiting.id }, data: { pendingApprovalSince: referenceDate } });

    const colleague = await tx.appointment.findFirst({
      where: { doctorId: { not: doctorId }, scheduledStart: { gte: start, lt: end }, status: { in: ["ARRIVED", "WAITING"] } },
      select: { id: true, patientId: true, doctorId: true, scheduledStart: true },
      orderBy: [{ scheduledStart: "asc" }, { id: "asc" }],
    });
    const desk = await tx.membership.findFirst({ where: { userId: staff.receptionUserId }, select: { id: true } });
    if (colleague === null || desk === null) return;
    const [transferId, requestedAt] = [uuidv7(), new Date(colleague.scheduledStart.getTime() + 10 * 60_000)];
    await tx.patientTransfer.create({
      data: injected({
        id: transferId, patientId: colleague.patientId, fromDoctorId: colleague.doctorId, toDoctorId: doctorId, appointmentId: colleague.id,
        status: "PENDING", initiatedByMembershipId: desk.id, createdAt: requestedAt,
      }),
    });
    await recordNotification(tx, staff.receptionUserId, {
      kind: "TRANSFER_REQUESTED", appointmentId: colleague.id, patientId: colleague.patientId, source: "RECEPTION", occurredAt: requestedAt,
      payload: { transferId, toDoctorId: doctorId },
    });
  });
}

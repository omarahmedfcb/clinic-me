// SCHEDULE-DESIGN §7: the appointment's own doctor approves or declines a booking the desk made past a daily cap. Approve clears the
// marker and queues the patient's confirmation; decline cancels it and tells the desk, who tells the patient. Pending ones list soonest first.
import type { RefusalParams } from "../../common/refusals.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { doctorIdForMembership } from "../clinical/clinical.access.ts";
import { recordNotification } from "../notifications/notifications.service.ts";
import { queueBookingConfirmation } from "../whatsapp/booking-messages.ts";
import { changeStatusInTx, type CallerContext } from "./appointments.service.ts";

export const DECLINED_REASON = "رفض الطبيب الحجز بعد اكتمال العدد";

type ApprovalResult =
  | { ok: true }
  | { ok: false; code: "NOT_FOUND" | "NOT_APPOINTMENT_DOCTOR" | "BOOKING_NOT_PENDING"; params: RefusalParams };

const NOT_LIVE = new Set(["CANCELLED", "NO_SHOW", "COMPLETED"]);

export async function decideBooking(
  caller: CallerContext,
  appointmentId: string,
  decision: "APPROVE" | "DECLINE",
  now: Date,
): Promise<ApprovalResult> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const appointment = await tx.appointment.findFirst({ where: { id: appointmentId } });
    if (appointment === null) return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "appointment" } as const };
    if ((await doctorIdForMembership(tx, caller.membershipId)) !== appointment.doctorId) {
      return { ok: false as const, code: "NOT_APPOINTMENT_DOCTOR" as const, params: {} };
    }
    if (appointment.pendingApprovalSince === null || NOT_LIVE.has(appointment.status)) {
      return { ok: false as const, code: "BOOKING_NOT_PENDING" as const, params: {} };
    }

    if (decision === "APPROVE") {
      await tx.appointment.update({ where: { id: appointmentId }, data: { pendingApprovalSince: null, updatedBy: caller.actor.userId } });
      // Told only while the patient is still to come; one already at the desk needs no message.
      if (appointment.status === "BOOKED" || appointment.status === "CONFIRMED") await queueBookingConfirmation(tx, appointment, now);
      return { ok: true as const };
    }

    const cancelled = await changeStatusInTx(tx, caller, appointment, "CANCEL", { reason: DECLINED_REASON, now });
    if (!cancelled.ok) return { ok: false as const, code: "BOOKING_NOT_PENDING" as const, params: {} };
    await tx.appointment.update({ where: { id: appointmentId }, data: { pendingApprovalSince: null } });
    const patient = await tx.patient.findFirst({ where: { id: appointment.patientId }, select: { fullNameAr: true, phoneE164: true } });
    await recordNotification(tx, caller.actor.userId, {
      kind: "BOOKING_DECLINED", appointmentId, patientId: appointment.patientId, source: appointment.source, occurredAt: now,
      payload: { patientName: patient?.fullNameAr ?? null, phone: patient?.phoneE164 ?? null, start: appointment.scheduledStart.toISOString() },
    });
    return { ok: true as const };
  });
}

export interface PendingBooking {
  appointmentId: string;
  patientName: string;
  serviceNameAr: string;
  serviceNameEn: string;
  scheduledStart: Date;
  status: string;
  pendingSince: Date;
  requestedByName: string | null;
}

export async function listPendingBookings(caller: CallerContext, now: Date): Promise<PendingBooking[]> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const doctorId = await doctorIdForMembership(tx, caller.membershipId);
    if (doctorId === null) return [];
    const rows = await tx.appointment.findMany({
      where: {
        doctorId, pendingApprovalSince: { not: null }, status: { notIn: ["CANCELLED", "NO_SHOW", "COMPLETED"] },
        scheduledStart: { gte: new Date(now.getTime() - 24 * 3_600_000) },
      },
      select: {
        id: true, scheduledStart: true, status: true, pendingApprovalSince: true, createdBy: true,
        patient: { select: { fullNameAr: true } }, service: { select: { nameAr: true, nameEn: true } },
      },
      orderBy: { scheduledStart: "asc" },
      take: 100,
    });
    const bookers = await tx.membership.findMany({
      where: { userId: { in: [...new Set(rows.map((row) => row.createdBy))] } }, select: { userId: true, user: { select: { fullName: true } } },
    });
    const nameOf = new Map(bookers.map((member) => [member.userId, member.user.fullName]));
    return rows.map((row) => ({
      appointmentId: row.id, patientName: row.patient.fullNameAr, serviceNameAr: row.service.nameAr, serviceNameEn: row.service.nameEn,
      scheduledStart: row.scheduledStart, status: row.status, pendingSince: row.pendingApprovalSince ?? now, requestedByName: nameOf.get(row.createdBy) ?? null,
    }));
  });
}

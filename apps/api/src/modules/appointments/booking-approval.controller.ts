// SCHEDULE-DESIGN §7: the doctor's approve and decline of a booking past a daily cap, the doctor's own pending list, and a day's remaining
// places per capped service for the booking dialog. Approve/decline are open to any staff role at the route; the service admits only the appointment's doctor.
import {
  BadRequestException, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards,
} from "@nestjs/common";
import { IsOptional, IsUUID, Matches } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { readSet } from "../../common/branch-read.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { resolveReadableDoctorId } from "../../common/doctor-scope.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "./appointments.service.ts";
import { decideBooking, listPendingBookings } from "./booking-approval.ts";
import { serviceCapsForDay } from "./service-caps.ts";

export class CapsForDayQueryDto {
  @IsUUID()
  doctorId!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "date must be YYYY-MM-DD" })
  date!: string;

  @IsOptional() @IsUUID()
  branchId?: string;
}

@Controller()
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class BookingApprovalController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return {
      tenantId: request.authClaims.tenantId,
      actor: actorContext.getOrThrow(),
      role: request.authClaims.role,
      membershipId: request.authClaims.membershipId,
    };
  }

  @Get("appointments-pending-approval")
  @RequirePermission("appointments.read")
  async pending(@Req() request: AuthenticatedRequest) {
    return { bookings: await listPendingBookings(this.caller(request), new Date()) };
  }

  @Post("appointments/:id/approve")
  @RequirePermission("appointments.read")
  async approve(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    return this.decide(request, id, "APPROVE");
  }

  @Post("appointments/:id/decline")
  @RequirePermission("appointments.read")
  async decline(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    return this.decide(request, id, "DECLINE");
  }

  @Get("schedule/caps-for-day")
  @RequirePermission("appointments.read")
  async capsForDay(@Req() request: AuthenticatedRequest, @Query() query: CapsForDayQueryDto) {
    const caller = this.caller(request);
    return withTenant(caller.tenantId, caller.actor, async (tx) => {
      const doctorId = await resolveReadableDoctorId(tx, caller, query.doctorId);
      if (doctorId === null) throw new NotFoundException(refusal("NOT_FOUND", { resource: "doctor" }));
      const { timezone } = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { timezone: true } });
      const set = readSet();
      const branchIds = query.branchId !== undefined ? [query.branchId] : set === null ? null : [...set.active];
      return { caps: await serviceCapsForDay(tx, { doctorId, date: query.date, timeZone: timezone, branchIds }) };
    });
  }

  private async decide(request: AuthenticatedRequest, id: string, decision: "APPROVE" | "DECLINE") {
    const result = await decideBooking(this.caller(request), id, decision, new Date());
    if (result.ok) return { ok: true };
    const body = refusal(result.code, result.params);
    if (result.code === "NOT_FOUND") throw new NotFoundException(body);
    if (result.code === "NOT_APPOINTMENT_DOCTOR") throw new ForbiddenException(body);
    if (result.code === "BOOKING_NOT_PENDING") throw new ConflictException(body);
    throw new BadRequestException(body);
  }
}

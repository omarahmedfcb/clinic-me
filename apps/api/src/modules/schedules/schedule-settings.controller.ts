// SCHEDULE-DESIGN: a doctor's daily caps and «إجازة اليوم», under `doctorSchedules.manage` like the rest of the schedule (Q8: whoever
// manages schedules). A doctor reaching a colleague gets 404, as everywhere in this controller family.
import {
  BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req,
  UnprocessableEntityException, UseGuards,
} from "@nestjs/common";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal, type RefusalCode, type RefusalParams } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { declareDayOff, previewDayOff } from "./day-off.ts";
import { DayOffDto, ReplaceDoctorServicesDto, ReplaceWeekdayCapsDto } from "./schedule-settings.dto.ts";
import { getDoctorServices, replaceDoctorServices } from "../doctors/doctor-services.ts";
import { getServiceCaps, replaceWeekdayCaps } from "./service-cap-settings.ts";
import type { ScheduleCaller } from "./schedules.service.ts";

function refuse(code: string, params: RefusalParams): never {
  const body = refusal(code as RefusalCode, params);
  if (code === "NOT_FOUND") throw new NotFoundException(body);
  if (code === "SCOPE_TOO_NARROW") throw new ForbiddenException(body);
  if (code === "DAY_OFF_IN_PAST") throw new UnprocessableEntityException(body);
  throw new BadRequestException(body);
}

@Controller("doctors/:doctorId/schedule")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class ScheduleSettingsController {
  private caller(request: AuthenticatedRequest): ScheduleCaller {
    return {
      tenantId: request.authClaims.tenantId,
      actor: actorContext.getOrThrow(),
      role: request.authClaims.role,
      membershipId: request.authClaims.membershipId,
    };
  }

  // Ruled 2026-11-19: the services this doctor offers; an empty set is every service.
  @Get("services")
  @RequirePermission("doctorSchedules.manage")
  async services(@Req() request: AuthenticatedRequest, @Param("doctorId", ParseUUIDPipe) doctorId: string) {
    const found = await getDoctorServices(this.caller(request), doctorId);
    if (found === null) refuse("NOT_FOUND", { resource: "doctor" });
    return found;
  }

  @Put("services")
  @RequirePermission("doctorSchedules.manage")
  async putServices(@Req() request: AuthenticatedRequest, @Param("doctorId", ParseUUIDPipe) doctorId: string, @Body() body: ReplaceDoctorServicesDto) {
    const result = await replaceDoctorServices(this.caller(request), doctorId, body.serviceIds);
    if (!result.ok) refuse(result.code, result.params as RefusalParams);
    return result.value;
  }

  @Get("caps")
  @RequirePermission("doctorSchedules.manage")
  async caps(@Req() request: AuthenticatedRequest, @Param("doctorId", ParseUUIDPipe) doctorId: string) {
    const found = await getServiceCaps(this.caller(request), doctorId);
    if (found === null) throw new NotFoundException(refusal("NOT_FOUND", { resource: "doctor" }));
    return found;
  }

  @Put("caps")
  @RequirePermission("doctorSchedules.manage")
  async putCaps(@Req() request: AuthenticatedRequest, @Param("doctorId", ParseUUIDPipe) doctorId: string, @Body() body: ReplaceWeekdayCapsDto) {
    const result = await replaceWeekdayCaps(this.caller(request), doctorId, {
      branchId: body.branchId, weekday: body.weekday, caps: body.caps.map((row) => ({ serviceId: row.serviceId, cap: row.cap ?? null })),
    });
    if (result.ok) return { ok: true };
    return refuse(result.code, result.params);
  }

  @Get("day-off")
  @RequirePermission("doctorSchedules.manage")
  async dayOffPreview(@Req() request: AuthenticatedRequest, @Param("doctorId", ParseUUIDPipe) doctorId: string, @Query() query: DayOffDto) {
    const result = await previewDayOff(this.caller(request), doctorId, query.date, new Date(), query.to);
    if (result.ok) return result.value;
    return refuse(result.code, result.params);
  }

  @Post("day-off")
  @RequirePermission("doctorSchedules.manage")
  async dayOff(@Req() request: AuthenticatedRequest, @Param("doctorId", ParseUUIDPipe) doctorId: string, @Body() body: DayOffDto) {
    const result = await declareDayOff(this.caller(request), doctorId, body.date, new Date(), body.to);
    if (result.ok) return result.value;
    return refuse(result.code, result.params);
  }
}

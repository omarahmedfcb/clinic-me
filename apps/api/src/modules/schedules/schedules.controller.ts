import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Post, Put, Req, UseGuards } from "@nestjs/common";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { CreateExceptionDto, ReplaceTemplatesDto } from "./schedules.dto.ts";
import {
  addException,
  getDoctorSchedule,
  removeException,
  replaceTemplates,
  type ScheduleCaller,
} from "./schedules.service.ts";

/**
 * Mapping only — and the one controller where `NOT_FOUND` carries extra weight.
 *
 * A DOCTOR has `own` on `doctorSchedules.manage`, so `PermissionGuard` lets them through and the
 * *service* decides whether this particular doctor is theirs. When it is not, the answer is 404,
 * identical to a doctor who does not exist. That is not politeness: producing a 403 would mean
 * having read a row the caller may not see, and would confirm which doctor ids are real.
 */
@Controller("doctors/:doctorId/schedule")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class SchedulesController {
  /** `role` and `membershipId` come from the validated token — `own` cannot be decided without them. */
  private caller(request: AuthenticatedRequest): ScheduleCaller {
    return {
      tenantId: request.authClaims.tenantId,
      actor: actorContext.getOrThrow(),
      role: request.authClaims.role,
      membershipId: request.authClaims.membershipId,
    };
  }

  @Get()
  @RequirePermission("doctorSchedules.manage")
  async get(@Req() request: AuthenticatedRequest, @Param("doctorId", ParseUUIDPipe) doctorId: string) {
    const schedule = await getDoctorSchedule(this.caller(request), doctorId);
    if (schedule === null) throw new NotFoundException("No such doctor.");
    return schedule;
  }

  @Put("templates")
  @RequirePermission("doctorSchedules.manage")
  async putTemplates(
    @Req() request: AuthenticatedRequest,
    @Param("doctorId", ParseUUIDPipe) doctorId: string,
    @Body() body: ReplaceTemplatesDto,
  ) {
    const result = await replaceTemplates(
      this.caller(request),
      doctorId,
      body.templates.map((t) => ({ ...t, validTo: t.validTo ?? null })),
    );
    if (result.ok) return { ok: true };
    if (result.reason === "NOT_FOUND") throw new NotFoundException(result.detail);
    throw new BadRequestException(result.detail);
  }

  @Post("exceptions")
  @RequirePermission("doctorSchedules.manage")
  async postException(
    @Req() request: AuthenticatedRequest,
    @Param("doctorId", ParseUUIDPipe) doctorId: string,
    @Body() body: CreateExceptionDto,
  ) {
    // The path names the doctor; the body may say `doctorId: null` to mean clinic-wide. A body
    // that names a *different* doctor is not honoured — the path wins, so an exception can never
    // be written against a doctor the URL did not authorise.
    const result = await addException(this.caller(request), {
      doctorId: body.doctorId === null ? null : doctorId,
      date: body.date,
      type: body.type,
      startTime: body.startTime ?? null,
      endTime: body.endTime ?? null,
      reason: body.reason ?? null,
    });
    if (result.ok) return { ok: true };
    if (result.reason === "NOT_FOUND") throw new NotFoundException(result.detail);
    throw new BadRequestException(result.detail);
  }

  @Delete("exceptions/:exceptionId")
  @RequirePermission("doctorSchedules.manage")
  async deleteException(
    @Req() request: AuthenticatedRequest,
    @Param("doctorId", ParseUUIDPipe) _doctorId: string,
    @Param("exceptionId", ParseUUIDPipe) exceptionId: string,
  ) {
    const result = await removeException(this.caller(request), exceptionId);
    if (result.ok) return { ok: true };
    throw new NotFoundException(result.detail);
  }
}

// CHARTS-DESIGN §14 (R4): the hearing record, read under visits.readContent and written under visits.write, each only for a doctor assigned
// ENT (§11.0). Reception holds neither, so it is refused at the route.
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from "@nestjs/common";
import { IsObject, IsOptional, IsString, IsUUID, MaxLength, ValidateIf } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { recordError } from "../records/record-http.ts";
import { getHearingRecord, saveHearingEntry } from "./hearing-record.ts";

export class HearingEntryDto {
  @IsOptional() @IsUUID() appointmentId?: string;
  @IsOptional() @IsUUID() visitId?: string;
  @IsObject() audiogram!: Record<string, unknown>;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(500) reason?: string | null;
}

export class HearingQuery {
  @IsOptional() @IsUUID() appointmentId?: string;
}

@Controller("patients/:id/hearing")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class HearingController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
  }

  @Get()
  @RequirePermission("visits.readContent")
  async record(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Query() query: HearingQuery) {
    const result = await getHearingRecord(this.caller(request), id, query.appointmentId ?? null, new Date());
    if (result.ok) return result.value;
    throw recordError(result.refusal.code, result.refusal.params);
  }

  @Post()
  @RequirePermission("visits.write")
  async save(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: HearingEntryDto) {
    const result = await saveHearingEntry(this.caller(request), id, {
      ...(body.appointmentId === undefined ? {} : { appointmentId: body.appointmentId }), ...(body.visitId === undefined ? {} : { visitId: body.visitId }),
      audiogram: body.audiogram, reason: body.reason ?? null,
    }, new Date());
    if (result.ok) return result.value;
    throw recordError(result.refusal.code, result.refusal.params);
  }
}

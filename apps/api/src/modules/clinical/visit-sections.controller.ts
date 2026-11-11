// Release F3: a visit's specialty sections on their own endpoints and DTO. Clinical content: read under visits.readContent,
// written under visits.write, so reception is refused at the route; never part of the appointment detail or the queue.
import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Put, Req, UnprocessableEntityException, UseGuards } from "@nestjs/common";
import { IsObject, IsString, MaxLength } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { SPECIALTY_CODES } from "../doctors/specialties.ts";
import { clinicalRefusal } from "./clinical.controller.ts";
import { amendVisitSection, type AmendSectionRefusal } from "./visit-section-amend.ts";
import { getVisitSections, openVisitSections, saveVisitSection, type SectionRefusal } from "./visit-sections.ts";

export class SaveVisitSectionDto {
  @IsObject()
  values!: Record<string, unknown>;
}

export class AmendVisitSectionDto {
  @IsObject()
  values!: Record<string, unknown>;

  @IsString() @MaxLength(500)
  reason!: string;
}

function sectionRefusal(refused: SectionRefusal | AmendSectionRefusal) {
  if (refused.code === "UNKNOWN_SECTION_FIELD" || refused.code === "SECTION_VALUE_INVALID") {
    return new UnprocessableEntityException(refusal(refused.code, refused.params));
  }
  return clinicalRefusal(refused);
}

@Controller("appointments/:id/visit/:visitId/sections")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class VisitSectionsController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
  }

  @Get()
  @RequirePermission("visits.readContent")
  async list(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) appointmentId: string, @Param("visitId", ParseUUIDPipe) visitId: string) {
    const result = await getVisitSections(this.caller(request), appointmentId, visitId, new Date());
    if (result.ok) return result.value;
    throw sectionRefusal(result.refusal);
  }

  @Post("open")
  @RequirePermission("visits.write")
  async open(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) appointmentId: string, @Param("visitId", ParseUUIDPipe) visitId: string) {
    const result = await openVisitSections(this.caller(request), appointmentId, visitId, new Date());
    if (result.ok) return result.value;
    throw sectionRefusal(result.refusal);
  }

  @Put(":code")
  @RequirePermission("visits.write")
  async save(
    @Req() request: AuthenticatedRequest,
    @Param("id", ParseUUIDPipe) appointmentId: string,
    @Param("visitId", ParseUUIDPipe) visitId: string,
    @Param("code") code: string,
    @Body() body: SaveVisitSectionDto,
  ) {
    if (!(SPECIALTY_CODES as readonly string[]).includes(code)) throw new NotFoundException(refusal("NOT_FOUND", { resource: "visit" }));
    const result = await saveVisitSection(this.caller(request), appointmentId, visitId, code, body.values, new Date());
    if (result.ok) return result.value;
    throw sectionRefusal(result.refusal);
  }

  @Post(":code/amend")
  @RequirePermission("visits.write")
  async amend(
    @Req() request: AuthenticatedRequest,
    @Param("id", ParseUUIDPipe) appointmentId: string,
    @Param("visitId", ParseUUIDPipe) visitId: string,
    @Param("code") code: string,
    @Body() body: AmendVisitSectionDto,
  ) {
    if (!(SPECIALTY_CODES as readonly string[]).includes(code)) throw new NotFoundException(refusal("NOT_FOUND", { resource: "visit" }));
    const result = await amendVisitSection(this.caller(request), appointmentId, visitId, code, { values: body.values, reason: body.reason }, new Date());
    if (result.ok) return result.value;
    throw sectionRefusal(result.refusal);
  }
}

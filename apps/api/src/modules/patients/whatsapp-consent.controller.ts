// The patient's file shows their WhatsApp consent, who recorded it and when, records it (as the desk's box does) and revokes it with a
// reason (ruled 2026-11-18, the record button added at the founder's review of 2026-11-19).
import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Req, UnprocessableEntityException, UseGuards } from "@nestjs/common";
import { IsString, MaxLength, MinLength } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { refusal } from "../../common/refusals.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { readWhatsAppConsent, recordDeskConsent, revokeDeskConsent } from "./whatsapp-consent.ts";

export class RevokeConsentDto {
  @IsString() @MinLength(1) @MaxLength(500)
  reason!: string;
}

@Controller("patients/:id/whatsapp-consent")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class WhatsAppConsentController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
  }

  @Get()
  @RequirePermission("patients.read")
  async read(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    const consent = await readWhatsAppConsent(this.caller(request), id);
    if (consent === null) throw new NotFoundException(refusal("NOT_FOUND", { resource: "patient" }));
    return consent;
  }

  // The file's «تسجيل موافقة شفهية» (founder's review, 2026-11-19): the same DESK_VERBAL entry the booking box writes, for the current phone.
  @Post()
  @RequirePermission("patients.write")
  async record(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    const caller = this.caller(request);
    if (!(await recordDeskConsent(caller, id, new Date()))) throw new NotFoundException(refusal("NOT_FOUND", { resource: "patient" }));
    return (await readWhatsAppConsent(caller, id))!;
  }

  @Post("revoke")
  @RequirePermission("patients.write")
  async revoke(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: RevokeConsentDto) {
    if (body.reason.trim() === "") throw new UnprocessableEntityException(refusal("REASON_REQUIRED", {}));
    const result = await revokeDeskConsent(this.caller(request), id, body.reason, new Date());
    if (result.ok) return result.consent;
    if (result.code === "NOT_FOUND") throw new NotFoundException(refusal("NOT_FOUND", { resource: "patient" }));
    throw new UnprocessableEntityException(refusal(result.code, {}));
  }
}

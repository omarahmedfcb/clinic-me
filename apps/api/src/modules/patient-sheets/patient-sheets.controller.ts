// CHARTS-DESIGN §17.2: a doctor sends a sheet from inside a visit (visits.write, the record's own gate); the visit's sends list under the
// button with their state. Reception holds neither permission, so it neither sends nor sees what was sent.
import { Body, Controller, Get, Post, Query, Req, UseGuards } from "@nestjs/common";
import { IsIn, IsUUID } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { recordError } from "../records/record-http.ts";
import { listSheetSends, sendSheet, type SheetRefusal } from "./patient-sheets.ts";
import { SHEET_KINDS, type SheetKind } from "./sheet-kinds.ts";

export class SendSheetDto {
  @IsUUID()
  appointmentId!: string;

  @IsIn([...SHEET_KINDS])
  kind!: SheetKind;
}

export class SheetSendsQuery {
  @IsUUID()
  appointmentId!: string;
}

const sheetError = (refused: SheetRefusal): Error => recordError(refused.code, refused.params);

@Controller("patient-sheets")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class PatientSheetsController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
  }

  @Post("send")
  @RequirePermission("visits.write")
  async send(@Req() request: AuthenticatedRequest, @Body() body: SendSheetDto) {
    const result = await sendSheet(this.caller(request), body.appointmentId, body.kind, new Date());
    if (result.ok) return result.value;
    throw sheetError(result.refusal);
  }

  @Get()
  @RequirePermission("visits.readContent")
  async list(@Req() request: AuthenticatedRequest, @Query() query: SheetSendsQuery) {
    const result = await listSheetSends(this.caller(request), query.appointmentId);
    if (result.ok) return result.value;
    throw sheetError(result.refusal);
  }
}

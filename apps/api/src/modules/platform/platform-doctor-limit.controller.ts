// G1a: the operator reads and sets one clinic's allowed doctor count; the set is audited into the clinic's own trail.
import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Req, UnprocessableEntityException, UseGuards } from "@nestjs/common";
import { IsInt, IsString, Max, MaxLength, Min } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { refusal } from "../../common/refusals.ts";
import { recordOperatorAction, recordOperatorRead } from "./platform-audit.ts";
import { setDoctorLimit, viewDoctorLimit } from "./platform-doctor-limit.ts";
import { PlatformAuthGuard, type PlatformRequest } from "./platform.guard.ts";

export class SetDoctorLimitDto {
  @IsInt() @Min(1) @Max(500) maxDoctors!: number;
  @IsString() @MaxLength(500) reason!: string;
}

@Controller("platform/clinics/:tenantId/doctor-limit")
@UseGuards(PlatformAuthGuard)
export class PlatformDoctorLimitController {
  @Get()
  async view(@Param("tenantId", ParseUUIDPipe) tenantId: string) {
    const actor = actorContext.getOrThrow();
    const view = await viewDoctorLimit(actor, tenantId);
    if (view === null) throw new NotFoundException(refusal("NOT_FOUND", { resource: "clinic" }));
    await recordOperatorRead(actor, { tenantId, entityType: "doctor_limit_changes", entityId: tenantId, what: `doctor limit and history (${view.history.length})` });
    return view;
  }

  @Post()
  @HttpCode(200)
  async set(@Req() request: PlatformRequest, @Param("tenantId", ParseUUIDPipe) tenantId: string, @Body() body: SetDoctorLimitDto) {
    const actor = actorContext.getOrThrow();
    const result = await setDoctorLimit(actor, tenantId, body);
    if (!result.ok) {
      const refused = refusal(result.code, result.params);
      throw result.code === "NOT_FOUND" ? new NotFoundException(refused) : new UnprocessableEntityException(refused);
    }
    await recordOperatorAction(actor, {
      tenantId,
      action: "UPDATE",
      entityType: "tenants",
      entityId: tenantId,
      detail: { maxDoctors: result.value.maxDoctors, previousLimit: result.value.previousLimit, reason: body.reason, by: request.platformAdmin.fullName },
    });
    return result.value;
  }
}

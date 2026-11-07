// G1a: the operator's raise-doctor-limit queue, the branch queue's shape. Decisions are audited into the clinic's own trail.
import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Req, UnprocessableEntityException, UseGuards } from "@nestjs/common";
import { IsBoolean, IsOptional, IsString, MaxLength } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { refusal } from "../../common/refusals.ts";
import { recordOperatorAction, recordOperatorRead } from "./platform-audit.ts";
import { decideDoctorLimitRequest, listDoctorLimitRequestQueue } from "./platform-doctor-limit-requests.ts";
import { PlatformAuthGuard, type PlatformRequest } from "./platform.guard.ts";

export class DecideDoctorLimitRequestDto {
  @IsBoolean() approve!: boolean;
  /** Required to reject; the clinic is told why. */
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

@Controller("platform/doctor-limit-requests")
@UseGuards(PlatformAuthGuard)
export class PlatformDoctorLimitRequestsController {
  @Get()
  async queue() {
    const actor = actorContext.getOrThrow();
    const requests = await listDoctorLimitRequestQueue(actor);
    await recordOperatorRead(actor, { entityType: "doctor_limit_requests", entityId: actor.userId, what: `doctor limit request queue (${requests.length})` });
    return { requests };
  }

  @Post(":requestId/decision")
  @HttpCode(200)
  async decide(@Req() request: PlatformRequest, @Param("requestId", ParseUUIDPipe) requestId: string, @Body() body: DecideDoctorLimitRequestDto) {
    const actor = actorContext.getOrThrow();
    const result = await decideDoctorLimitRequest(actor, requestId, body);
    if (!result.ok) {
      const refused = refusal(result.code, result.params);
      throw result.code === "NOT_FOUND" ? new NotFoundException(refused) : new UnprocessableEntityException(refused);
    }
    await recordOperatorAction(actor, {
      tenantId: result.value.tenantId,
      action: "UPDATE",
      entityType: "doctor_limit_requests",
      entityId: requestId,
      detail: { status: result.value.status, maxDoctors: result.value.maxDoctors, reason: body.reason ?? null, by: request.platformAdmin.fullName },
    });
    return result.value;
  }
}

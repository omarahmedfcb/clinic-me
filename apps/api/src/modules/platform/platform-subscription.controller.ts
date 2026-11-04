// From #204 (Omar): the operator records a renewal, the range that was paid for. Operator-only, and trailed like every console write.
import { Body, Controller, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Req, UnprocessableEntityException, UseGuards } from "@nestjs/common";
import { IsString, Matches } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { refusal } from "../../common/refusals.ts";
import { recordOperatorAction } from "./platform-audit.ts";
import { PlatformAuthGuard, type PlatformRequest } from "./platform.guard.ts";
import { renewSubscription } from "./subscription-renewal.ts";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export class RenewSubscriptionDto {
  @IsString() @Matches(ISO_DAY) subscriptionStartsOn!: string;
  @IsString() @Matches(ISO_DAY) renewalOn!: string;
}

@Controller("platform/clinics")
@UseGuards(PlatformAuthGuard)
export class PlatformSubscriptionController {
  @Post(":tenantId/renewal")
  @HttpCode(200)
  async renew(@Req() request: PlatformRequest, @Param("tenantId", ParseUUIDPipe) tenantId: string, @Body() body: RenewSubscriptionDto) {
    const actor = actorContext.getOrThrow();
    const result = await renewSubscription(actor, tenantId, { startsOn: body.subscriptionStartsOn, endsOn: body.renewalOn });
    if (!result.ok) {
      const payload = refusal(result.code, result.params);
      throw result.code === "NOT_FOUND" ? new NotFoundException(payload) : new UnprocessableEntityException(payload);
    }
    await recordOperatorAction(actor, {
      tenantId,
      action: "UPDATE",
      entityType: "platform_clinic_files",
      entityId: tenantId,
      detail: { ...result.value, by: request.platformAdmin.fullName },
    });
    return result.value;
  }
}

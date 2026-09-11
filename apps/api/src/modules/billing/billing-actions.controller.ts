import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { RecordPaymentDto, ReviewLineDto } from "./billing.controller.ts";
import { recordPayment } from "./desk.ts";
import { listReviewQueue, reviewChargeLine } from "./review-queue.ts";

/**
 * Payments and the review queue, which are not scoped to one charge.
 *
 * A separate controller because the path is different, not because the rules are: recording money
 * is `payments.record` like the desk, and the review queue is `clinicSettings.manage` -- admin and
 * owner only, which is who ruling 2 gives the queue to.
 */
@Controller()
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class BillingActionsController {
  private caller(request: AuthenticatedRequest) {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow() };
  }

  /** Q19: `chargeId` may be absent, and the payment waits for a charge to attach itself to. */
  @Post("payments")
  @RequirePermission("payments.record")
  async pay(@Req() request: AuthenticatedRequest, @Body() body: RecordPaymentDto) {
    const result = await recordPayment(
      this.caller(request),
      {
        chargeId: body.chargeId ?? null,
        patientId: body.patientId,
        appointmentId: body.appointmentId ?? null,
        amountMinor: body.amountMinor,
        method: body.method,
      },
      new Date(),
    );
    if (result.ok) return result.value;
    const body2 = refusal(result.code, result.params);
    if (result.code === "NOT_FOUND") throw new NotFoundException(body2);
    throw new BadRequestException(body2);
  }

  @Get("charge-lines/needs-review")
  @RequirePermission("clinicSettings.manage")
  async queue(@Req() request: AuthenticatedRequest) {
    return listReviewQueue(this.caller(request));
  }

  @Post("charge-lines/:lineId/review")
  @RequirePermission("clinicSettings.manage")
  async review(
    @Req() request: AuthenticatedRequest,
    @Param("lineId", ParseUUIDPipe) lineId: string,
    @Body() body: ReviewLineDto,
  ) {
    const result = await reviewChargeLine(
      this.caller(request),
      lineId,
      { correctedPriceMinor: body.correctedPriceMinor ?? null },
      new Date(),
    );
    if (result.ok) return result.value;
    const payload = refusal(result.code, result.params);
    if (result.code === "NOT_FOUND") throw new NotFoundException(payload);
    throw new ConflictException(payload);
  }
}

import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Post,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from "@nestjs/common";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { RecordPaymentDto } from "./billing.controller.ts";
import { recordPayment } from "./desk.ts";
import { getPaymentsOverview } from "./payments-overview.ts";

/**
 * Payments that are not scoped to one charge: the «المدفوعات» screen and taking money.
 *
 * **The two halves are separate capabilities on purpose (R2).** `payments.read` carries the screen,
 * which an admin sees in full; `payments.record` carries the act, which an admin does not hold.
 */
@Controller()
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class BillingActionsController {
  private caller(request: AuthenticatedRequest) {
    return {
      tenantId: request.authClaims.tenantId,
      actor: actorContext.getOrThrow(),
      role: request.authClaims.role,
      membershipId: request.authClaims.membershipId,
    };
  }

  @Get("payments/overview")
  @RequirePermission("payments.read")
  async overview(@Req() request: AuthenticatedRequest) {
    return getPaymentsOverview(this.caller(request), new Date());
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
    const payload = refusal(result.code, result.params);
    if (result.code === "NOT_FOUND") throw new NotFoundException(payload);
    // The doctor holds the capability and not the clinic's permission to use it: a fact about the
    // person, which is what 403 says.
    if (result.code === "COLLECTION_NOT_ALLOWED") throw new ForbiddenException(payload);
    // Well formed and refusable on content, like the payer split: 422, not 400.
    if (result.code === "PAYMENT_EXCEEDS_BALANCE") throw new UnprocessableEntityException(payload);
    throw new BadRequestException(payload);
  }
}

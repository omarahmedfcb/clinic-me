import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from "@nestjs/common";
import { IsInt, Min } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import {
  getPayerSplit,
  setPayerShare,
  type SplitRefusalReason,
  type SplitResult,
} from "./payer-split.ts";

export class SetPayerShareDto {
  /** Minor units, never a float and never formatted as a currency (CLAUDE.md). */
  @IsInt()
  @Min(0)
  payerShareMinor!: number;
}

/**
 * The payer split — Phase 5 PR 7.
 *
 * **`payments.record`**: this is a money decision taken at the desk, and it is the capability
 * reception already holds for taking money. It is not `clinicSettings.manage` — the split is a fact
 * about one invoice, not a configuration — and not a new capability, because adding one is a change
 * to the permission matrix that `CLAUDE.md` says to ask about rather than make in passing.
 */
@Controller("charges/:chargeId")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class BillingController {
  private caller(request: AuthenticatedRequest) {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow() };
  }

  private unwrap<T>(result: SplitResult<T>): T {
    if (result.ok) return result.value;

    const code: SplitRefusalReason = result.code;
    const body = refusal(code, result.params);
    switch (code) {
      case "NOT_FOUND":
        throw new NotFoundException(body);
      case "ALREADY_SETTLED":
        throw new ConflictException(body);
      case "SPLIT_EXCEEDS_CHARGE":
        // Well-formed and refusable on content: 422, not 400, which is reserved for a shape the
        // server never offered.
        throw new UnprocessableEntityException(body);
      default:
        throw new BadRequestException(body);
    }
  }

  @Get("split")
  @RequirePermission("payments.record")
  async split(@Req() request: AuthenticatedRequest, @Param("chargeId", ParseUUIDPipe) chargeId: string) {
    return this.unwrap(await getPayerSplit(this.caller(request), chargeId));
  }

  @Put("split")
  @RequirePermission("payments.record")
  async setSplit(
    @Req() request: AuthenticatedRequest,
    @Param("chargeId", ParseUUIDPipe) chargeId: string,
    @Body() body: SetPayerShareDto,
  ) {
    return this.unwrap(await setPayerShare(this.caller(request), chargeId, body.payerShareMinor));
  }
}

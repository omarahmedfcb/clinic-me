import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
  UnprocessableEntityException,
  UseGuards,
} from "@nestjs/common";
import { IsString, Matches } from "class-validator";
import { SkipThrottle, ThrottlerGuard } from "@nestjs/throttler";
import { actorContext } from "../../common/actor-context.ts";
import { refusal } from "../../common/refusals.ts";
import { SKIP_PASSWORD_THROTTLER } from "../auth/auth-throttle.ts";
import { LoginDto } from "../auth/auth.dto.ts";
import { normalisePhone, loginCountry } from "../auth/phone.ts";
import { verifyCredentials } from "../auth/user-lookup.ts";
import { beginTotpEnrolment, confirmTotpEnrolment, verifySecondFactor } from "./platform-operators.ts";
import { issuePlatformToken } from "./platform-token.ts";
import { operatorTotpRequired } from "./totp-policy.ts";
import { PendingPlatformGuard, type PendingPlatformRequest } from "./platform-pending.guard.ts";
import { PlatformAuthGuard, type PlatformRequest } from "./platform.guard.ts";

/** The same sentence for every way of failing to sign in. */
const INVALID_CREDENTIALS = "Invalid credentials.";

export class TotpCodeDto {
  /** Six digits. Spaces are stripped by the verifier, so a pasted `123 456` is accepted. */
  @IsString() @Matches(/^[\d\s]{6,8}$/) totpCode!: string;
}

/**
 * The operator's surface — pilot-readiness 0a, with the second factor added 2026-09-15.
 *
 * **It reads no tenant-scoped row, ever.** Nothing here calls `withTenant`, so
 * `app.current_tenant_id` is never bound and every RLS policy on every clinical and financial table
 * evaluates false. That is a property of not having a tenant, and
 * `platform-isolation.integration.spec.ts` holds it by querying those tables from an operator's
 * session and requiring zero rows.
 *
 * **Signing in is two steps.** The password buys a five-minute `pending` token that opens only the
 * enrolment and challenge routes below; `PlatformAuthGuard` demands a `full` one, so every route
 * added later is behind the second factor by default rather than by being remembered.
 */
@Controller("platform")
export class PlatformController {
  /**
   * Throttled like the clinic login, and for the same reason: Argon2id is deliberately slow, so an
   * unthrottled verify is a cheap way to make the server do expensive work.
   */
  @Post("login")
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @SkipThrottle(SKIP_PASSWORD_THROTTLER)
  async login(
    @Body() body: LoginDto,
  ): Promise<{
    pendingToken?: string;
    accessToken?: string;
    fullName: string;
    totpEnrolled: boolean;
    totpRequired: boolean;
  }> {
    // No early return, matching the clinic login: an unparseable identifier costs the same verify
    // as a real one, so timing does not distinguish them.
    const identifier = normalisePhone(body.identifier, loginCountry()) ?? body.identifier;
    const user = await verifyCredentials(identifier, body.password);

    // **The flag is checked here and again on every request** (see `PlatformAuthGuard`). A clinic
    // account that is not an operator gets the same answer as a wrong password: whether an account
    // exists and merely lacks the flag is not something an unauthenticated caller should learn.
    if (!user || !user.isPlatformAdmin) throw new UnauthorizedException(INVALID_CREDENTIALS);

    /*
     * **The only path that mints a `full` token from a password alone**, and it cannot exist in
     * production: `assertOperatorTotpAllowed` refuses to boot with `OPERATOR_TOTP=off` when
     * `NODE_ENV=production`, so this branch is unreachable on a live deployment by construction
     * rather than by a check somebody has to remember here.
     *
     * It exists because the second factor blocked a review on 2026-09-15: a reviewer with no
     * authenticator could not satisfy the code prompt, and the enrolment screen sat behind it.
     */
    if (!operatorTotpRequired()) {
      return {
        accessToken: await issuePlatformToken(user.id, "full"),
        fullName: user.fullName,
        totpEnrolled: user.totpConfirmedAt !== null,
        totpRequired: false,
      };
    }

    // Otherwise never a `full` token from here. The password alone opens nothing, which is what
    // "2FA required for every operator" means when it is enforced rather than configured.
    return {
      pendingToken: await issuePlatformToken(user.id, "pending"),
      fullName: user.fullName,
      totpEnrolled: user.totpConfirmedAt !== null,
      totpRequired: true,
    };
  }

  /**
   * Hands over a fresh secret for an account that has none — the first sign-in, or after an owner
   * has reset a lost authenticator.
   *
   * The secret leaves the server exactly once, to the holder of a token that has already passed the
   * password. Refused outright for an account that already has a confirmed factor, so this cannot
   * become a way to replace somebody's authenticator by visiting a URL.
   */
  @Post("totp/enrol")
  @HttpCode(200)
  @UseGuards(PendingPlatformGuard)
  async enrol(@Req() request: PendingPlatformRequest): Promise<{ secretBase32: string; otpauthUri: string }> {
    const result = await beginTotpEnrolment(actorContext.getOrThrow(), request.pendingOperator.userId);
    if (!result.ok) throw new UnprocessableEntityException(refusal(result.code, result.params));
    return result.value;
  }

  /** Proves the authenticator was imported, and turns the pending token into a usable one. */
  @Post("totp/confirm")
  @HttpCode(200)
  @UseGuards(PendingPlatformGuard)
  async confirm(
    @Req() request: PendingPlatformRequest,
    @Body() body: TotpCodeDto,
  ): Promise<{ accessToken: string; fullName: string }> {
    const result = await confirmTotpEnrolment(
      actorContext.getOrThrow(),
      request.pendingOperator.userId,
      body.totpCode,
      new Date(),
    );
    if (!result.ok) throw new UnprocessableEntityException(refusal(result.code, result.params));

    return {
      accessToken: await issuePlatformToken(request.pendingOperator.userId, "full"),
      fullName: request.pendingOperator.fullName,
    };
  }

  /**
   * The challenge at every subsequent sign-in.
   *
   * A wrong code is `401` with the same sentence as a wrong password, not a refusal code: at this
   * point the caller has proved nothing that entitles them to be told which half failed.
   */
  @Post("totp/verify")
  @HttpCode(200)
  @UseGuards(ThrottlerGuard, PendingPlatformGuard)
  async verify(
    @Req() request: PendingPlatformRequest,
    @Body() body: TotpCodeDto,
  ): Promise<{ accessToken: string; fullName: string }> {
    const passed = await verifySecondFactor(request.pendingOperator.userId, body.totpCode, new Date());
    if (!passed) throw new UnauthorizedException(INVALID_CREDENTIALS);

    return {
      accessToken: await issuePlatformToken(request.pendingOperator.userId, "full"),
      fullName: request.pendingOperator.fullName,
    };
  }

  /** Who the operator is, and which seat they hold — the console reads it to decide what to show. */
  @Get("me")
  @UseGuards(PlatformAuthGuard)
  me(@Req() request: PlatformRequest): { userId: string; fullName: string; platformRole: string } {
    return request.platformAdmin;
  }
}

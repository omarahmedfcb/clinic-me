// The #317 incident (2026-11-23): a refused sign-in is recorded through record_sign_in_refusal(), with the identifier as normalised, the
// address, the agent and a reason class, never the password. A failed record is logged, and never changes the answer the caller gets.
import { ExecutionContext, Injectable, Logger } from "@nestjs/common";
import { ThrottlerGuard, type ThrottlerLimitDetail } from "@nestjs/throttler";
import type { Request } from "express";
import type { SignInRefusalReason } from "../../generated/prisma/enums.ts";
import { prisma } from "../../prisma/client.ts";
import { loginCountry, normalisePhone } from "./phone.ts";

const logger = new Logger("SignInRefusals");

export const loginIdentifier = (typed: string): string => normalisePhone(typed, loginCountry()) ?? typed;

export async function refusalFor(identifier: string): Promise<{ userId: string | null; reason: SignInRefusalReason }> {
  const user = await prisma.user.findFirst({ where: { OR: [{ phoneE164: identifier }, { email: identifier }] }, select: { id: true, status: true } });
  if (user === null) return { userId: null, reason: "UNKNOWN_ACCOUNT" };
  return { userId: user.id, reason: user.status === "ACTIVE" ? "WRONG_PASSWORD" : "ACCOUNT_INACTIVE" };
}

export async function recordSignInRefusal(input: { userId: string | null; identifier: string; ip: string; userAgent: string; reason: SignInRefusalReason }): Promise<void> {
  try {
    await prisma.$executeRaw`SELECT record_sign_in_refusal(${input.userId}::uuid, ${input.identifier}, ${input.ip}, ${input.userAgent}, ${input.reason}::"SignInRefusalReason")`;
  } catch (error) {
    logger.error(`a refused sign-in could not be recorded (${input.reason}): ${(error as Error | null)?.message ?? String(error)}`);
  }
}

@Injectable()
export class SignInThrottlerGuard extends ThrottlerGuard {
  protected override async throwThrottlingException(context: ExecutionContext, detail: ThrottlerLimitDetail): Promise<void> {
    const request = context.switchToHttp().getRequest<Request>();
    const typed = typeof (request.body as { identifier?: unknown } | undefined)?.identifier === "string" ? (request.body as { identifier: string }).identifier : "";
    const identifier = loginIdentifier(typed);
    const { userId } = await refusalFor(identifier);
    await recordSignInRefusal({ userId, identifier, ip: request.ip ?? "unknown", userAgent: request.get("user-agent") ?? "unknown", reason: "THROTTLED" });
    return super.throwThrottlingException(context, detail);
  }
}

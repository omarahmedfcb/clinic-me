// ATTENDANCE-DESIGN v2 §2: a throttled staff-link request is recorded like a throttled sign-in, against the link's clinic when the token
// resolves; the lockout itself is the throttler's.
import { type ExecutionContext, Injectable } from "@nestjs/common";
import { ThrottlerGuard, type ThrottlerLimitDetail } from "@nestjs/throttler";
import type { Request } from "express";
import { prisma } from "../../prisma/client.ts";
import { recordLinkRefusal, sha256, TOKEN_SHAPE } from "./staff-link.ts";

@Injectable()
export class StaffLinkThrottlerGuard extends ThrottlerGuard {
  protected override async throwThrottlingException(context: ExecutionContext, detail: ThrottlerLimitDetail): Promise<void> {
    const request = context.switchToHttp().getRequest<Request>();
    const token = String(request.params["token"] ?? "");
    const [row] = TOKEN_SHAPE.test(token)
      ? await prisma.$queryRaw<{ tenant_id: string; staff_member_id: string }[]>`SELECT tenant_id, staff_member_id FROM resolve_staff_link(${sha256(token)})`
      : [];
    await recordLinkRefusal(row?.tenant_id ?? null, row?.staff_member_id ?? null, "THROTTLED", { ip: request.ip ?? "unknown", userAgent: request.get("user-agent") ?? "unknown" });
    return super.throwThrottlingException(context, detail);
  }
}

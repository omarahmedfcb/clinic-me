// Ruled 2026-11-03: the operator reads the expiry pass's report for a deploy and confirms it; until then the worker acts on nothing.
// Operator-only. The read is trailed in the vendor's trail; the confirmation by the table's own audit trigger, with who and how.
import { Controller, Get, HttpCode, NotFoundException, Param, Post, UseGuards } from "@nestjs/common";
import { actorContext } from "../../common/actor-context.ts";
import { refusal } from "../../common/refusals.ts";
import { recordOperatorRead } from "./platform-audit.ts";
import { PlatformAuthGuard } from "./platform.guard.ts";
import { confirmPassReport, listPassReports } from "./subscription-pass.ts";

@Controller("platform/subscription-pass")
@UseGuards(PlatformAuthGuard)
export class PlatformSubscriptionPassController {
  @Get()
  async list() {
    const actor = actorContext.getOrThrow();
    const reports = await listPassReports(actor);
    await recordOperatorRead(actor, { entityType: "subscription_pass_reports", entityId: actor.userId, what: `subscription pass reports (${reports.length})` });
    return { reports };
  }

  @Post(":commit/confirm")
  @HttpCode(200)
  async confirm(@Param("commit") commit: string) {
    if (!(await confirmPassReport(actorContext.getOrThrow(), commit, "console"))) {
      throw new NotFoundException(refusal("NOT_FOUND", { resource: "subscriptionPassReport" }));
    }
    return { confirmed: true };
  }
}

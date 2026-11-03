// Step 9: the console's read of one clinic's branch limit, grace, the clinic's choice and the limit's history.
import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, UseGuards } from "@nestjs/common";
import { actorContext } from "../../common/actor-context.ts";
import { refusal } from "../../common/refusals.ts";
import { recordOperatorRead } from "./platform-audit.ts";
import { viewBranchLimit } from "./platform-branch-limit-view.ts";
import { PlatformAuthGuard } from "./platform.guard.ts";

@Controller("platform/clinics/:tenantId/branch-limit")
@UseGuards(PlatformAuthGuard)
export class PlatformBranchLimitController {
  @Get()
  async view(@Param("tenantId", ParseUUIDPipe) tenantId: string) {
    const actor = actorContext.getOrThrow();
    const view = await viewBranchLimit(actor, tenantId);
    if (view === null) throw new NotFoundException(refusal("NOT_FOUND", { resource: "clinic" }));
    await recordOperatorRead(actor, { tenantId, entityType: "branch_limit_changes", entityId: tenantId, what: `branch limit and history (${view.history.length})` });
    return view;
  }
}

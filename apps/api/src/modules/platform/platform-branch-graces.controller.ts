// Unresolved grace periods across clinics, deferred ones first: how the operator learns a suspension waits on bookings (6.3).
import { Controller, Get, UseGuards } from "@nestjs/common";
import { actorContext } from "../../common/actor-context.ts";
import { listUnresolvedGraces } from "./platform-branch-requests.ts";
import { PlatformAuthGuard } from "./platform.guard.ts";

@Controller("platform/branch-limit-graces")
@UseGuards(PlatformAuthGuard)
export class PlatformBranchGracesController {
  @Get()
  async list() {
    return { graces: await listUnresolvedGraces(actorContext.getOrThrow()) };
  }
}

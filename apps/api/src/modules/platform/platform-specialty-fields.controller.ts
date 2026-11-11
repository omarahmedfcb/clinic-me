// Release F6: the operator's read of the fields doctors added. A cross-clinic list, so the vendor's trail only, one row per view
// (ruled 2026-11-01).
import { Controller, Get, UseGuards } from "@nestjs/common";
import { actorContext } from "../../common/actor-context.ts";
import { recordOperatorRead } from "./platform-audit.ts";
import { listAddedSpecialtyFields } from "./platform-specialty-fields.ts";
import { PlatformAuthGuard } from "./platform.guard.ts";

@Controller("platform/specialty-fields")
@UseGuards(PlatformAuthGuard)
export class PlatformSpecialtyFieldsController {
  @Get()
  async list() {
    const actor = actorContext.getOrThrow();
    const fields = await listAddedSpecialtyFields(actor);
    await recordOperatorRead(actor, { entityType: "doctor_section_templates", entityId: actor.userId, what: `specialty fields doctors added (${fields.length})` });
    return { fields };
  }
}

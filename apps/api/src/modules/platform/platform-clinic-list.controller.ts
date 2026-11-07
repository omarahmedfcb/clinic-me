// G1b: the console's clinic list, view-only: every filter, a name search and the count. Each read is in the vendor's trail.
import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { SPECIALTY_CODES } from "../doctors/specialties.ts";
import { BRANCH_FILTERS, SUBSCRIPTION_STATES, WHATSAPP_FILTERS, type ClinicListQuery } from "./clinic-list-filter.ts";
import { recordOperatorRead } from "./platform-audit.ts";
import { listClinicFiles } from "./platform-clinic-list.ts";
import { PlatformAuthGuard } from "./platform.guard.ts";

export class ClinicListQueryDto implements ClinicListQuery {
  @IsOptional() @IsString() @MaxLength(120) q?: string;
  @IsOptional() @IsIn(["ACTIVE", "SUSPENDED", "ARCHIVED"]) status?: string;
  @IsOptional() @IsIn([...SUBSCRIPTION_STATES]) subscription?: ClinicListQuery["subscription"];
  @IsOptional() @IsIn([...WHATSAPP_FILTERS]) whatsapp?: ClinicListQuery["whatsapp"];
  @IsOptional() @IsIn([...BRANCH_FILTERS]) branches?: ClinicListQuery["branches"];
  @IsOptional() @IsIn([...SPECIALTY_CODES]) specialty?: string;
  @IsOptional() @IsString() @MaxLength(120) city?: string;
  @IsOptional() @IsUUID() accountOwner?: string;
}

@Controller("platform/clinic-list")
@UseGuards(PlatformAuthGuard)
export class PlatformClinicListController {
  @Get()
  async list(@Query() query: ClinicListQueryDto) {
    const actor = actorContext.getOrThrow();
    const result = await listClinicFiles(actor, query);
    await recordOperatorRead(actor, { entityType: "tenants", entityId: actor.userId, what: `clinic list (${result.count})` });
    return result;
  }
}

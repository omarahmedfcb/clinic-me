// Release F2: a doctor's own copies of their specialty fields. Under `visits.write`, the doctor's charting
// capability; the service then narrows to the caller's own doctor record, so another doctor's copy is a 404.
import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req, UnprocessableEntityException, UseGuards } from "@nestjs/common";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { CreateSectionTemplateDto, UpdateSectionTemplateDto } from "./section-templates.dto.ts";
import {
  adoptLatestSectionTemplate,
  createOwnSectionTemplate,
  listOwnSectionTemplates,
  updateOwnSectionTemplate,
  type CopyOutcome,
  type SectionCaller,
} from "./section-templates.service.ts";

@Controller()
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class SectionTemplatesController {
  private caller(request: AuthenticatedRequest): SectionCaller {
    return { tenantId: request.authClaims.tenantId, membershipId: request.authClaims.membershipId, actor: actorContext.getOrThrow() };
  }

  private answer(outcome: CopyOutcome) {
    if (outcome.ok) return outcome.copy;
    if (outcome.code === "NOT_FOUND") throw new NotFoundException(refusal("NOT_FOUND", { resource: "sectionTemplate" }));
    if (outcome.code === "DEFAULT_FIELD_FIXED") throw new UnprocessableEntityException(refusal(outcome.code, { name: outcome.name }));
    throw new UnprocessableEntityException(refusal(outcome.code, {}));
  }

  @Get("me/section-templates")
  @RequirePermission("visits.write")
  async list(@Req() request: AuthenticatedRequest) {
    return listOwnSectionTemplates(this.caller(request));
  }

  @Post("me/section-templates")
  @RequirePermission("visits.write")
  async create(@Req() request: AuthenticatedRequest, @Body() body: CreateSectionTemplateDto) {
    return this.answer(await createOwnSectionTemplate(this.caller(request), body.code));
  }

  @Patch("section-templates/:id")
  @RequirePermission("visits.write")
  async update(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: UpdateSectionTemplateDto) {
    return this.answer(await updateOwnSectionTemplate(this.caller(request), id, body.fields));
  }

  @Post("section-templates/:id/adopt")
  @RequirePermission("visits.write")
  async adopt(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    return this.answer(await adoptLatestSectionTemplate(this.caller(request), id));
  }
}

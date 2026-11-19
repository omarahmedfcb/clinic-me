// CHARTS-DESIGN §13 (R3): the nutrition record, the foods, and the diet templates; read under visits.readContent, written under
// visits.write, and each only for a doctor assigned NUTRITION (§11.0). Reception holds neither, so it sees none of it.
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { IsBoolean, IsIn, IsNumber, IsObject, IsOptional, IsString, IsUUID, MaxLength, ValidateIf } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import type { RefusalParams } from "../../common/refusals.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { recordError } from "../records/record-http.ts";
import { addClinicFood, foodsFor } from "./clinic-foods.ts";
import { createTemplate, listTemplates, updateTemplate } from "./diet-templates.ts";
import { FOOD_CATEGORIES } from "./food-csv.ts";
import { getNutritionRecord, saveNutritionEntry } from "./nutrition-record.ts";

export class NutritionEntryDto {
  @IsOptional() @IsUUID() appointmentId?: string;
  @IsOptional() @IsUUID() visitId?: string;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsNumber() waistCm?: number | null;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsNumber() bodyFatPct?: number | null;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsNumber() targetWeightKg?: number | null;
  @IsObject() plan!: Record<string, unknown>;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(500) reason?: string | null;
}

export class ClinicFoodDto {
  @IsIn([...FOOD_CATEGORIES]) category!: string;
  @IsString() @MaxLength(120) nameAr!: string;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(120) nameEn?: string | null;
  @IsString() @MaxLength(60) portionAr!: string;
  @IsNumber() portionG!: number;
  @IsNumber() kcal!: number;
  @IsNumber() proteinG!: number;
  @IsNumber() carbsG!: number;
  @IsNumber() fatG!: number;
  @IsNumber() fiberG!: number;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(200) notes?: string | null;
}

export class DietTemplateDto {
  @IsString() @MaxLength(120) name!: string;
  @IsBoolean() private!: boolean;
  @IsObject() plan!: Record<string, unknown>;
}

export class NutritionQuery {
  @IsOptional() @IsUUID() appointmentId?: string;
}

@Controller()
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class NutritionController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
  }

  private unwrap<T>(result: { ok: true; value: T } | { ok: false; refusal: { code: string; params: RefusalParams } }): T {
    if (result.ok) return result.value;
    throw recordError(result.refusal.code, result.refusal.params);
  }

  @Get("patients/:id/nutrition")
  @RequirePermission("visits.readContent")
  async record(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Query() query: NutritionQuery) {
    return this.unwrap(await getNutritionRecord(this.caller(request), id, query.appointmentId ?? null, new Date()));
  }

  @Post("patients/:id/nutrition")
  @RequirePermission("visits.write")
  async save(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: NutritionEntryDto) {
    return this.unwrap(await saveNutritionEntry(this.caller(request), id, {
      ...(body.appointmentId === undefined ? {} : { appointmentId: body.appointmentId }), ...(body.visitId === undefined ? {} : { visitId: body.visitId }),
      waistCm: body.waistCm ?? null, bodyFatPct: body.bodyFatPct ?? null, targetWeightKg: body.targetWeightKg ?? null, plan: body.plan, reason: body.reason ?? null,
    }, new Date()));
  }

  @Get("nutrition/foods")
  @RequirePermission("visits.readContent")
  async foods(@Req() request: AuthenticatedRequest) {
    return this.unwrap(await foodsFor(this.caller(request)));
  }

  @Post("nutrition/foods")
  @RequirePermission("visits.write")
  async addFood(@Req() request: AuthenticatedRequest, @Body() body: ClinicFoodDto) {
    return this.unwrap(await addClinicFood(this.caller(request), body));
  }

  @Get("nutrition/templates")
  @RequirePermission("visits.readContent")
  async templates(@Req() request: AuthenticatedRequest) {
    return this.unwrap(await listTemplates(this.caller(request)));
  }

  @Post("nutrition/templates")
  @RequirePermission("visits.write")
  async createTemplate(@Req() request: AuthenticatedRequest, @Body() body: DietTemplateDto) {
    return this.unwrap(await createTemplate(this.caller(request), body));
  }

  @Patch("nutrition/templates/:templateId")
  @RequirePermission("visits.write")
  async updateTemplate(@Req() request: AuthenticatedRequest, @Param("templateId", ParseUUIDPipe) templateId: string, @Body() body: DietTemplateDto) {
    return this.unwrap(await updateTemplate(this.caller(request), templateId, body));
  }

  @Post("nutrition/templates/:templateId/archive")
  @RequirePermission("visits.write")
  async archiveTemplate(@Req() request: AuthenticatedRequest, @Param("templateId", ParseUUIDPipe) templateId: string) {
    this.unwrap(await updateTemplate(this.caller(request), templateId, { archive: true }));
    return { archived: true };
  }
}

// Step 8: the clinic admin's branches (BRANCHES-DESIGN §9 A): list, create within the limit, edit, suspend. Never delete.
// Clinic-level, like every setting; the operator's side (the limit itself) stays on the console.
import { Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req, UnprocessableEntityException, UseGuards } from "@nestjs/common";
import { IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { createBranch, listBranches, suspendBranch, updateBranch, type AdminResult } from "./branches-admin.ts";

const PREFIX = /^[A-Za-z0-9]{1,6}$/;

export class CreateBranchDto {
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(200) nameEn?: string | null;
  @IsString() @MinLength(1) @MaxLength(500) address!: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(500) addressEn?: string | null;
  @IsString() @MinLength(1) @MaxLength(40) phone!: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(40) secondaryPhone?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(200) printedWorkingHours?: string | null;
  @IsString() @Matches(PREFIX) receiptPrefix!: string;
  @IsString() @Matches(PREFIX) invoicePrefix!: string;
}

export class UpdateBranchDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) name?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(200) nameEn?: string | null;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(500) address?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(500) addressEn?: string | null;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(40) phone?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(40) secondaryPhone?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(200) printedWorkingHours?: string | null;
  @IsOptional() @IsString() @Matches(PREFIX) receiptPrefix?: string;
  @IsOptional() @IsString() @Matches(PREFIX) invoicePrefix?: string;
}

export class SuspendBranchDto {
  @IsString() @MinLength(1) @MaxLength(500) reason!: string;
}

@Controller("branches")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class BranchesAdminController {
  private caller(request: AuthenticatedRequest) {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow() };
  }

  private unwrap<T>(result: AdminResult<T>): T {
    if (result.ok) return result.value;
    const body = refusal(result.code, result.params);
    if (result.code === "NOT_FOUND") throw new NotFoundException(body);
    if (result.code === "BRANCH_HAS_FUTURE_BOOKINGS" || result.code === "PREFIX_TAKEN" || result.code === "PREFIX_FIXED") throw new ConflictException(body);
    throw new UnprocessableEntityException(body);
  }

  @Get()
  @RequirePermission("clinicSettings.manage")
  async list(@Req() request: AuthenticatedRequest) {
    return listBranches(this.caller(request));
  }

  @Post()
  @RequirePermission("clinicSettings.manage")
  async create(@Req() request: AuthenticatedRequest, @Body() body: CreateBranchDto) {
    return this.unwrap(await createBranch(this.caller(request), body));
  }

  @Patch(":id")
  @RequirePermission("clinicSettings.manage")
  async update(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: UpdateBranchDto) {
    return this.unwrap(await updateBranch(this.caller(request), id, body));
  }

  @Post(":id/suspend")
  @HttpCode(200)
  @RequirePermission("clinicSettings.manage")
  async suspend(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: SuspendBranchDto) {
    return this.unwrap(await suspendBranch(this.caller(request), id, body.reason, new Date()));
  }
}

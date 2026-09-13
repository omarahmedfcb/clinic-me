import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from "@nestjs/common";
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import {
  createStaff,
  listStaff,
  resetStaffPassword,
  setStaffStatus,
  updateStaff,
  STAFF_ROLES,
  type StaffRefusalReason,
  type StaffResult,
} from "./staff.service.ts";

export class CreateStaffDto {
  @IsString() @IsNotEmpty() @MaxLength(120) fullName!: string;
  /** Any notation a human types; parsed with the clinic's country as the hint (CLAUDE.md). */
  @IsString() @IsNotEmpty() @MaxLength(40) phone!: string;
  /** Doctors are not created here — the Doctors tab owns that record. */
  @IsIn(STAFF_ROLES) role!: (typeof STAFF_ROLES)[number];
}

/** Any subset: the dialog sends what was changed. Every field is re-validated as if it were new. */
export class UpdateStaffDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120) fullName?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(40) phone?: string;
  @IsOptional() @IsIn(STAFF_ROLES) role?: (typeof STAFF_ROLES)[number];
}

export class SetStatusDto {
  @IsIn(["ACTIVE", "SUSPENDED"]) status!: "ACTIVE" | "SUSPENDED";
}

/**
 * «المستخدمون» — Phase 5 PR 10. **Admin only**, through `users.manage`.
 *
 * The temporary password appears in exactly one place: the response to the request that created it.
 * It is Argon2-hashed on the way in, so no later read can produce it and no second request can
 * recover it — which is what "shown once" has to mean to be worth saying.
 */
@Controller("staff")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class StaffController {
  private caller(request: AuthenticatedRequest) {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow() };
  }

  /** The clinic's own country, for parsing a typed number. Never assumed to be Egypt (CLAUDE.md). */
  private country(): "EG" | "SA" | "AE" {
    const configured = process.env["DEFAULT_PHONE_COUNTRY"];
    return configured === "SA" || configured === "AE" ? configured : "EG";
  }

  private unwrap<T>(result: StaffResult<T>): T {
    if (result.ok) return result.value;
    const code: StaffRefusalReason = result.code;
    const body = refusal(code, result.params);
    switch (code) {
      case "NOT_FOUND":
        throw new NotFoundException(body);
      case "ALREADY_A_MEMBER":
      case "DUPLICATE_PHONE":
        throw new ConflictException(body);
      case "NOT_EDITABLE_HERE":
        // Well formed, and refused on content: that record belongs to the Doctors tab.
        throw new UnprocessableEntityException(body);
      case "LAST_ADMIN":
      case "SELF_SUSPEND":
        // Well formed and refusable on content: the clinic would be left with nobody to administer
        // it, or the caller would be locked out of the screen that undoes what they just did.
        throw new UnprocessableEntityException(body);
      default:
        throw new BadRequestException(body);
    }
  }

  @Get()
  @RequirePermission("users.manage")
  async list(@Req() request: AuthenticatedRequest) {
    return listStaff(this.caller(request));
  }

  @Post()
  @RequirePermission("users.manage")
  async create(@Req() request: AuthenticatedRequest, @Body() body: CreateStaffDto) {
    return this.unwrap(
      await createStaff(
        this.caller(request),
        { fullName: body.fullName, phone: body.phone, role: body.role },
        this.country(),
      ),
    );
  }

  @Patch(":membershipId")
  @RequirePermission("users.manage")
  async update(
    @Req() request: AuthenticatedRequest,
    @Param("membershipId", ParseUUIDPipe) membershipId: string,
    @Body() body: UpdateStaffDto,
  ) {
    return this.unwrap(
      await updateStaff(
        this.caller(request),
        membershipId,
        {
          ...(body.fullName === undefined ? {} : { fullName: body.fullName }),
          ...(body.phone === undefined ? {} : { phone: body.phone }),
          ...(body.role === undefined ? {} : { role: body.role }),
        },
        this.country(),
      ),
    );
  }

  @Post(":membershipId/status")
  @RequirePermission("users.manage")
  async status(
    @Req() request: AuthenticatedRequest,
    @Param("membershipId", ParseUUIDPipe) membershipId: string,
    @Body() body: SetStatusDto,
  ) {
    return this.unwrap(await setStaffStatus(this.caller(request), membershipId, body.status));
  }

  @Post(":membershipId/password")
  @RequirePermission("users.manage")
  async resetPassword(
    @Req() request: AuthenticatedRequest,
    @Param("membershipId", ParseUUIDPipe) membershipId: string,
  ) {
    return this.unwrap(await resetStaffPassword(this.caller(request), membershipId));
  }
}

// Step 8 B (BRANCHES-DESIGN §9 B): the clinic's public links, plain HTTPS URLs the bot may offer. Not secrets, so read back.
// Null clears a link; an absent key leaves it alone. The database refuses anything that is not HTTPS.
import { Body, Controller, Get, Put, Req, UseGuards } from "@nestjs/common";
import { IsOptional, Length, Matches, ValidateIf } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { withTenant } from "../../prisma/with-tenant.ts";

const HTTPS = /^https:\/\/\S+$/;
const SELECT = { facebookUrl: true, instagramUrl: true, googleUrl: true } as const;

export class SaveSocialLinksDto {
  @IsOptional() @ValidateIf((_, v) => v !== null) @Matches(HTTPS) @Length(9, 2048) facebookUrl?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @Matches(HTTPS) @Length(9, 2048) instagramUrl?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @Matches(HTTPS) @Length(9, 2048) googleUrl?: string | null;
}

@Controller("clinic/social-links")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class SocialLinksController {
  @Get()
  @RequirePermission("clinicSettings.manage")
  async read(@Req() request: AuthenticatedRequest) {
    const tenantId = request.authClaims.tenantId;
    const row = await withTenant(tenantId, actorContext.getOrThrow(), (tx) =>
      tx.tenant.findFirstOrThrow({ where: { id: tenantId }, select: SELECT }),
    );
    return row;
  }

  @Put()
  @RequirePermission("clinicSettings.manage")
  async save(@Req() request: AuthenticatedRequest, @Body() body: SaveSocialLinksDto) {
    const tenantId = request.authClaims.tenantId;
    return withTenant(tenantId, actorContext.getOrThrow(), (tx) =>
      tx.tenant.update({ where: { id: tenantId }, data: body, select: SELECT }),
    );
  }
}

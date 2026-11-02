import { BadGatewayException, BadRequestException, Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Post, Req, UseGuards } from "@nestjs/common";
import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { refusal } from "../../common/refusals.ts";
import { connectWhatsApp, disconnectWhatsApp } from "./whatsapp-connect.ts";
import { readConnectionSummary } from "./whatsapp-connections.ts";
import { reconnectWhatsApp } from "./whatsapp-reconnect.ts";

export class ReconnectDto {
  @IsString()
  @MinLength(10)
  @MaxLength(2048)
  code!: string;

  @IsString()
  @Matches(/^\d{5,32}$/)
  wabaId!: string;

  // Absent on a coexistence completion event; the server finds the number itself then.
  @IsOptional()
  @IsString()
  @Matches(/^\d{5,32}$/)
  phoneNumberId?: string;
}

/** Step 8 B: what Meta's popup handed back, with #204's names. The ids are the browser's claim; the service verifies them. */
export class ConnectWhatsAppDto extends ReconnectDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{5,32}$/)
  businessId?: string;

  @IsBoolean()
  skipRegistration!: boolean;
}

/**
 * The clinic's own WhatsApp connection: is it working, and the way back when it is not. Owner and
 * admin only (`clinicSettings.manage`) -- it is the clinic's credential, not the desk's.
 */
@Controller("whatsapp/connection")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class WhatsAppConnectionController {
  /** `null` for a clinic with no connection row (the .env test number): nothing to show. */
  @Get()
  @RequirePermission("clinicSettings.manage")
  async summary(@Req() request: AuthenticatedRequest) {
    const tenantId = request.authClaims.tenantId;
    const actor = actorContext.getOrThrow();
    const tenant = await withTenant(tenantId, actor, (tx) =>
      tx.tenant.findFirst({ where: { id: tenantId }, select: { whatsappEnabled: true } }),
    );
    return { enabled: tenant?.whatsappEnabled === true, connection: await readConnectionSummary(tenantId, actor) };
  }

  /** Step 8 B: the one writer of the connection. The token is stored encrypted and never returned. */
  @Post()
  @RequirePermission("clinicSettings.manage")
  async connect(@Req() request: AuthenticatedRequest, @Body() body: ConnectWhatsAppDto) {
    const result = await connectWhatsApp({ tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow() }, body);
    // The webhook signing secret, shown once here and never read back. Meta's token and the bot's secret never leave the server.
    if (result.ok) return { connected: true, webhookSecret: result.webhookSecret };
    if (result.reason === "META_SETUP_FAILED") throw new BadGatewayException({ reason: result.reason });
    if (result.reason === "ALREADY_CONNECTED" || result.reason === "NUMBER_ALREADY_CONNECTED") {
      throw new ConflictException({ reason: result.reason });
    }
    throw new BadRequestException({ reason: result.reason });
  }

  /** Step 8 B: the clinic ends its own connection. WhatsApp stays enabled; it can connect again. */
  @Post("disconnect")
  @HttpCode(200)
  @RequirePermission("clinicSettings.manage")
  async disconnect(@Req() request: AuthenticatedRequest) {
    const result = await disconnectWhatsApp({ tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow() }, new Date());
    if (result.ok) return { disconnected: true };
    throw new NotFoundException(refusal("NOT_FOUND", { resource: "whatsappConnection" }));
  }

  @Post("reconnect")
  @RequirePermission("clinicSettings.manage")
  async reconnect(@Req() request: AuthenticatedRequest, @Body() body: ReconnectDto) {
    const result = await reconnectWhatsApp(
      { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow() },
      body,
    );
    if (result.ok) return { reconnected: true };
    if (result.reason === "META_SETUP_FAILED") throw new BadGatewayException({ reason: result.reason });
    throw new BadRequestException({ reason: result.reason });
  }
}

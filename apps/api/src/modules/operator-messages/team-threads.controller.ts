// G2a: the clinic admin's routes for NOMED team messages: the threads and the bell's count, a thread's messages, starting one or
// replying to an operator message, replying, and marking it read. Clinic-level, on the same capability as the inbox.
import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Req, UseGuards } from "@nestjs/common";
import { IsOptional, IsString, IsUUID, Matches, MaxLength } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { listThreads, markThreadRead, replyToThread, startThread, threadMessages, type ThreadResult } from "./team-threads.ts";

/** Not blank, and the database's own limit: the CHECK refuses the same. */
const NOT_BLANK = /\S/;

export class TeamMessageDto {
  @IsString() @Matches(NOT_BLANK) @MaxLength(4000) body!: string;
}

export class StartTeamThreadDto extends TeamMessageDto {
  @IsOptional() @IsUUID() originMessageId?: string;
}

@Controller("team-threads")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class TeamThreadsController {
  private caller(request: AuthenticatedRequest) {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow() };
  }

  private unwrap<T>(result: ThreadResult<T>): T {
    if (result.ok) return result.value;
    throw new NotFoundException(refusal(result.code, result.params));
  }

  @Get()
  @RequirePermission("clinicSettings.manage")
  async list(@Req() request: AuthenticatedRequest) {
    return listThreads(this.caller(request));
  }

  @Get(":id/messages")
  @RequirePermission("clinicSettings.manage")
  async messages(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    return { messages: this.unwrap(await threadMessages(this.caller(request), id)) };
  }

  @Post()
  @RequirePermission("clinicSettings.manage")
  async start(@Req() request: AuthenticatedRequest, @Body() body: StartTeamThreadDto) {
    return this.unwrap(await startThread(this.caller(request), body));
  }

  @Post(":id/messages")
  @RequirePermission("clinicSettings.manage")
  async reply(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: TeamMessageDto) {
    return this.unwrap(await replyToThread(this.caller(request), id, body.body));
  }

  @Post(":id/read")
  @HttpCode(204)
  @RequirePermission("clinicSettings.manage")
  async read(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    if (!(await markThreadRead(this.caller(request), id))) throw new NotFoundException(refusal("NOT_FOUND", { resource: "teamThread" }));
  }
}

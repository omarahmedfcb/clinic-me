// The clinic admin's side of operator messages (step 6.4, files G2c). Clinic-level: a message is to the clinic, not a branch.
import { Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Req, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { ObjectNotFound, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { clinicFileCopy, listInbox, markRead, unreadCount } from "./operator-messages.ts";
import { sendTeamFile } from "./team-attachment-http.ts";
import { TEAM_STORE } from "./team-store.ts";

const NOT_FOUND = () => new NotFoundException(refusal("NOT_FOUND", { resource: "operatorMessage" }));

@Controller("operator-messages")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class OperatorMessagesController {
  constructor(@Inject(TEAM_STORE) private readonly store: StorageProvider) {}

  private caller(request: AuthenticatedRequest) {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow() };
  }

  @Get()
  @RequirePermission("clinicSettings.manage")
  async inbox(@Req() request: AuthenticatedRequest) {
    return listInbox(this.caller(request));
  }

  @Get("unread")
  @RequirePermission("clinicSettings.manage")
  async unread(@Req() request: AuthenticatedRequest) {
    return { unread: await unreadCount(this.caller(request)) };
  }

  @Post(":id/read")
  @HttpCode(200)
  @RequirePermission("clinicSettings.manage")
  async read(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    if (!(await markRead(this.caller(request), id))) throw NOT_FOUND();
    return { read: true };
  }

  @Get(":id/files/:fileId/content")
  @RequirePermission("clinicSettings.manage")
  async content(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Param("fileId", ParseUUIDPipe) fileId: string, @Res() response: Response): Promise<void> {
    const copy = await clinicFileCopy(this.caller(request), id, fileId);
    if (copy === null) throw NOT_FOUND();
    try {
      sendTeamFile(response, { fileName: copy.fileName, contentType: copy.contentType, bytes: await this.store.get(copy.storageKey) });
    } catch (error) {
      if (error instanceof ObjectNotFound) throw NOT_FOUND();
      throw error;
    }
  }
}

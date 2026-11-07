// G2b: the clinic admin's team files: attach to one's own message, list a thread's, download one. Same capability as threads.
import { Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Req, Res, UploadedFile as Uploaded, UseGuards, UseInterceptors } from "@nestjs/common";
import type { Response } from "express";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import type { StorageProvider } from "../attachments/storage/storage-provider.ts";
import { refuseTeamFile, sendTeamFile, teamFileInterceptor } from "./team-attachment-http.ts";
import { attachToMessage, listThreadAttachments, readThreadAttachment, type UploadedFile } from "./team-attachments.ts";
import { TEAM_STORE } from "./team-store.ts";

@Controller("team-threads/:id")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class TeamAttachmentsController {
  constructor(@Inject(TEAM_STORE) private readonly store: StorageProvider) {}

  private caller(request: AuthenticatedRequest) {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow() };
  }

  @Post("messages/:messageId/files")
  @RequirePermission("clinicSettings.manage")
  @UseInterceptors(teamFileInterceptor())
  async attach(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Param("messageId", ParseUUIDPipe) messageId: string, @Uploaded() file: UploadedFile | undefined) {
    const result = await attachToMessage(this.caller(request), this.store, id, messageId, file);
    return result.ok ? result.value : refuseTeamFile(result.code, result.params);
  }

  @Get("files")
  @RequirePermission("clinicSettings.manage")
  async list(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    return { attachments: await listThreadAttachments(this.caller(request), id) };
  }

  @Get("files/:fileId/content")
  @RequirePermission("clinicSettings.manage")
  async content(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Param("fileId", ParseUUIDPipe) fileId: string, @Res() response: Response): Promise<void> {
    const file = await readThreadAttachment(this.caller(request), this.store, id, fileId);
    if (file === null) throw new NotFoundException(refusal("NOT_FOUND", { resource: "teamThread" }));
    sendTeamFile(response, file);
  }
}

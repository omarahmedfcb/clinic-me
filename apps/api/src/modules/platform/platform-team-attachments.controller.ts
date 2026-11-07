// G2b: the operator's team files: attach to the team's own message, list a thread's, download one. The upload is the row's
// own trigger audit in the clinic's trail; the reads are in the vendor's.
import { Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Res, UploadedFile as Uploaded, UseGuards, UseInterceptors } from "@nestjs/common";
import type { Response } from "express";
import { actorContext } from "../../common/actor-context.ts";
import { refusal } from "../../common/refusals.ts";
import type { StorageProvider } from "../attachments/storage/storage-provider.ts";
import { refuseTeamFile, sendTeamFile, teamFileInterceptor } from "../operator-messages/team-attachment-http.ts";
import type { UploadedFile } from "../operator-messages/team-attachments.ts";
import { TEAM_STORE } from "../operator-messages/team-store.ts";
import { recordOperatorRead } from "./platform-audit.ts";
import { attachAsTeam, listTeamAttachments, readTeamAttachment } from "./platform-team-attachments.ts";
import { PlatformAuthGuard } from "./platform.guard.ts";

@Controller("platform/team-threads/:threadId")
@UseGuards(PlatformAuthGuard)
export class PlatformTeamAttachmentsController {
  constructor(@Inject(TEAM_STORE) private readonly store: StorageProvider) {}

  @Post("messages/:messageId/files")
  @UseInterceptors(teamFileInterceptor())
  async attach(@Param("threadId", ParseUUIDPipe) threadId: string, @Param("messageId", ParseUUIDPipe) messageId: string, @Uploaded() file: UploadedFile | undefined) {
    const result = await attachAsTeam(actorContext.getOrThrow(), this.store, threadId, messageId, file);
    return result.ok ? result.value : refuseTeamFile(result.code, result.params);
  }

  @Get("files")
  async list(@Param("threadId", ParseUUIDPipe) threadId: string) {
    const actor = actorContext.getOrThrow();
    const attachments = await listTeamAttachments(actor, threadId);
    if (attachments === null) throw new NotFoundException(refusal("NOT_FOUND", { resource: "teamThread" }));
    await recordOperatorRead(actor, { entityType: "team_thread_attachments", entityId: threadId, what: `team thread files (${attachments.length})` });
    return { attachments };
  }

  @Get("files/:fileId/content")
  async content(@Param("threadId", ParseUUIDPipe) threadId: string, @Param("fileId", ParseUUIDPipe) fileId: string, @Res() response: Response): Promise<void> {
    const actor = actorContext.getOrThrow();
    const file = await readTeamAttachment(actor, this.store, threadId, fileId);
    if (file === null) throw new NotFoundException(refusal("NOT_FOUND", { resource: "teamThread" }));
    await recordOperatorRead(actor, { entityType: "team_thread_attachments", entityId: fileId, what: `team thread file ${file.fileName}` });
    sendTeamFile(response, file);
  }
}

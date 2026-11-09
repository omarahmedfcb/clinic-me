// G2c: the operator's files on a send: attach to one's own send (by its batch), download one. The upload is audited by its
// rows' triggers; the download is a read in the vendor's trail.
import { Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Res, UploadedFile as Uploaded, UseGuards, UseInterceptors } from "@nestjs/common";
import type { Response } from "express";
import { actorContext } from "../../common/actor-context.ts";
import { refusal } from "../../common/refusals.ts";
import type { StorageProvider } from "../attachments/storage/storage-provider.ts";
import { refuseTeamFile, sendTeamFile, teamFileInterceptor } from "../operator-messages/team-attachment-http.ts";
import type { UploadedFile } from "../operator-messages/team-attachments.ts";
import { TEAM_STORE } from "../operator-messages/team-store.ts";
import { recordOperatorRead } from "./platform-audit.ts";
import { attachToBatch, readOperatorFile } from "./platform-message-files.ts";
import { PlatformAuthGuard } from "./platform.guard.ts";

@Controller("platform/messages")
@UseGuards(PlatformAuthGuard)
export class PlatformMessageFilesController {
  constructor(@Inject(TEAM_STORE) private readonly store: StorageProvider) {}

  @Post("batches/:batchId/files")
  @UseInterceptors(teamFileInterceptor())
  async attach(@Param("batchId", ParseUUIDPipe) batchId: string, @Uploaded() file: UploadedFile | undefined) {
    const result = await attachToBatch(actorContext.getOrThrow(), this.store, batchId, file);
    return result.ok ? result.value : refuseTeamFile(result.code, result.params);
  }

  @Get("files/:fileId/content")
  async content(@Param("fileId", ParseUUIDPipe) fileId: string, @Res() response: Response): Promise<void> {
    const actor = actorContext.getOrThrow();
    const file = await readOperatorFile(actor, this.store, fileId);
    if (file === null) throw new NotFoundException(refusal("NOT_FOUND", { resource: "operatorMessage" }));
    await recordOperatorRead(actor, { entityType: "operator_message_files", entityId: fileId, what: `operator message file ${file.fileName}` });
    sendTeamFile(response, file);
  }
}

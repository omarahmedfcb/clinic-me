// The operator's messages to clinic admins (step 6.4): send to one clinic or all, and read the history. Console screen: step 9.
import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsOptional, IsString, IsUUID, Matches, MaxLength } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { refusal } from "../../common/refusals.ts";
import { recordOperatorRead } from "./platform-audit.ts";
import { filesByMessage } from "./platform-message-files.ts";
import { listMessageRecipients, listSentMessages, sendOperatorMessage, sendToClinics } from "./platform-messages.ts";
import { PlatformAuthGuard } from "./platform.guard.ts";

export class SendOperatorMessageDto {
  @IsString() @MaxLength(4000) @Matches(/\S/) body!: string;
  /** Absent: every active clinic. */
  @IsOptional() @IsUUID() tenantId?: string;
}

export class SendToClinicsDto {
  @IsString() @MaxLength(4000) @Matches(/\S/) body!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID("all", { each: true }) tenantIds!: string[];
}

@Controller("platform/messages")
@UseGuards(PlatformAuthGuard)
export class PlatformMessagesController {
  @Get()
  async history() {
    const actor = actorContext.getOrThrow();
    const messages = await listSentMessages(actor);
    const files = await filesByMessage(actor, messages.map((m) => m.id));
    await recordOperatorRead(actor, { entityType: "operator_messages", entityId: actor.userId, what: `message history (${messages.length})` });
    return { messages: messages.map((m) => ({ ...m, files: files.get(m.id) ?? [] })) };
  }

  @Get(":messageId/recipients")
  async recipients(@Param("messageId", ParseUUIDPipe) messageId: string) {
    const actor = actorContext.getOrThrow();
    const recipients = await listMessageRecipients(actor, messageId);
    if (recipients === null) throw new NotFoundException(refusal("NOT_FOUND", { resource: "operatorMessage" }));
    await recordOperatorRead(actor, { entityType: "operator_message_recipients", entityId: messageId, what: `message recipients (${recipients.length})` });
    return { recipients };
  }

  @Post("to-clinics")
  async sendToMany(@Body() body: SendToClinicsDto) {
    const result = await sendToClinics(actorContext.getOrThrow(), body);
    if (!result.ok) throw new NotFoundException(refusal(result.code, result.params));
    return result.value;
  }

  @Post()
  async send(@Body() body: SendOperatorMessageDto) {
    const result = await sendOperatorMessage(actorContext.getOrThrow(), body);
    if (!result.ok) throw new NotFoundException(refusal(result.code, result.params));
    return result.value;
  }
}

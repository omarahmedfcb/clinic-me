// G2a: the console's NOMED team threads: the inbox (by state), a thread's messages, the team's reply and closing. Reads are in
// the vendor's trail; the reply and the close write their own audited rows into the clinic's trail.
import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from "@nestjs/common";
import { IsIn, IsOptional, IsString, Matches, MaxLength } from "class-validator";
import { actorContext } from "../../common/actor-context.ts";
import { refusal } from "../../common/refusals.ts";
import { recordOperatorRead } from "./platform-audit.ts";
import { closeThread, listTeamThreads, replyAsTeam, teamThreadMessages, THREAD_STATES, type ThreadState } from "./platform-team-threads.ts";
import { PlatformAuthGuard } from "./platform.guard.ts";

export class ThreadQueryDto {
  @IsOptional() @IsIn([...THREAD_STATES]) state?: ThreadState;
}

export class TeamReplyDto {
  @IsString() @Matches(/\S/) @MaxLength(4000) body!: string;
}

const NOT_FOUND = () => new NotFoundException(refusal("NOT_FOUND", { resource: "teamThread" }));

@Controller("platform/team-threads")
@UseGuards(PlatformAuthGuard)
export class PlatformTeamThreadsController {
  @Get()
  async inbox(@Query() query: ThreadQueryDto) {
    const actor = actorContext.getOrThrow();
    const threads = await listTeamThreads(actor, query.state);
    await recordOperatorRead(actor, { entityType: "team_threads", entityId: actor.userId, what: `team threads (${threads.length})` });
    return { threads };
  }

  @Get(":threadId/messages")
  async messages(@Param("threadId", ParseUUIDPipe) threadId: string) {
    const actor = actorContext.getOrThrow();
    const messages = await teamThreadMessages(actor, threadId);
    if (messages === null) throw NOT_FOUND();
    await recordOperatorRead(actor, { entityType: "team_thread_messages", entityId: threadId, what: `team thread (${messages.length})` });
    return { messages };
  }

  @Post(":threadId/messages")
  async reply(@Param("threadId", ParseUUIDPipe) threadId: string, @Body() body: TeamReplyDto) {
    const replied = await replyAsTeam(actorContext.getOrThrow(), threadId, body.body);
    if (replied === null) throw NOT_FOUND();
    return { id: replied.id };
  }

  @Post(":threadId/close")
  @HttpCode(204)
  async close(@Param("threadId", ParseUUIDPipe) threadId: string) {
    if ((await closeThread(actorContext.getOrThrow(), threadId)) === null) throw NOT_FOUND();
  }
}

import { Module } from "@nestjs/common";
import { OperatorMessagesController } from "./operator-messages.controller.ts";
import { TeamThreadsController } from "./team-threads.controller.ts";

@Module({ controllers: [OperatorMessagesController, TeamThreadsController] })
export class OperatorMessagesModule {}

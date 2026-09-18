import { Module } from "@nestjs/common";
import { BotController } from "./bot.controller.ts";

/** The controller only, like the modules it borrows from: the services are plain functions. */
@Module({ controllers: [BotController] })
export class BotModule {}

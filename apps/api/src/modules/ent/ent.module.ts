import { Module } from "@nestjs/common";
import { HearingController } from "./hearing.controller.ts";

@Module({ controllers: [HearingController] })
export class EntModule {}

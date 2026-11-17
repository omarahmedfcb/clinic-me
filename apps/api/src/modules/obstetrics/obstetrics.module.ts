import { Module } from "@nestjs/common";
import { PregnancyController } from "./pregnancy.controller.ts";

@Module({ controllers: [PregnancyController] })
export class ObstetricsModule {}

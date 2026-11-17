import { Module } from "@nestjs/common";
import { ScheduleSettingsController } from "./schedule-settings.controller.ts";
import { SchedulesController } from "./schedules.controller.ts";

/** Controller only — the service is plain functions, so the AI tool layer needs no container. */
@Module({ controllers: [SchedulesController, ScheduleSettingsController] })
export class SchedulesModule {}

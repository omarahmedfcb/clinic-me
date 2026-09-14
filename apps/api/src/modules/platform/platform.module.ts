import { Module } from "@nestjs/common";
import { PlatformClinicsController } from "./platform-clinics.controller.ts";
import { PlatformController } from "./platform.controller.ts";

@Module({ controllers: [PlatformController, PlatformClinicsController] })
export class PlatformModule {}

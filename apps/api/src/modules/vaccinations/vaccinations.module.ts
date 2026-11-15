import { Module } from "@nestjs/common";
import { VaccinationsController } from "./vaccinations.controller.ts";

@Module({ controllers: [VaccinationsController] })
export class VaccinationsModule {}

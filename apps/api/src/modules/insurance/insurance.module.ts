import { Module } from "@nestjs/common";
import { InsuranceController } from "./insurance.controller.ts";

@Module({ controllers: [InsuranceController] })
export class InsuranceModule {}

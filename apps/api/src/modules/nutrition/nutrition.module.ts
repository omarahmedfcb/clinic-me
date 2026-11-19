import { Module } from "@nestjs/common";
import { NutritionController } from "./nutrition.controller.ts";

@Module({ controllers: [NutritionController] })
export class NutritionModule {}

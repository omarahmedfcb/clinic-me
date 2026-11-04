import { Module } from "@nestjs/common";
import { SectionTemplatesController } from "./section-templates.controller.ts";

@Module({ controllers: [SectionTemplatesController] })
export class SectionTemplatesModule {}

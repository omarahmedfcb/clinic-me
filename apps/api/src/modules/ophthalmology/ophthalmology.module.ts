import { Module } from "@nestjs/common";
import { EyeController } from "./eye.controller.ts";

@Module({ controllers: [EyeController] })
export class OphthalmologyModule {}

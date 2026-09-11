import { Module } from "@nestjs/common";
import { MembershipsController } from "./memberships.controller.ts";
import { StaffController } from "./staff.controller.ts";

@Module({ controllers: [MembershipsController, StaffController] })
export class MembershipsModule {}

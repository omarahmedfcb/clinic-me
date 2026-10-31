import { Module } from "@nestjs/common";
import { BranchLimitController } from "./branch-limit.controller.ts";
import { BranchRequestsController } from "./branch-requests.controller.ts";

@Module({ controllers: [BranchRequestsController, BranchLimitController] })
export class BranchesModule {}

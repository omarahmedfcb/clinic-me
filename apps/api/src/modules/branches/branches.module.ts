import { Module } from "@nestjs/common";
import { BranchRequestsController } from "./branch-requests.controller.ts";

@Module({ controllers: [BranchRequestsController] })
export class BranchesModule {}

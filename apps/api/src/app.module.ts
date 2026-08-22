import { Module } from "@nestjs/common";
import { HealthModule } from "./modules/health/health.module.ts";
import { PrismaModule } from "./prisma/prisma.module.ts";

@Module({
  imports: [PrismaModule, HealthModule],
})
export class AppModule {}

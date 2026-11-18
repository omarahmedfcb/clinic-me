import { Module } from "@nestjs/common";
import { ThrottlingModule } from "../../common/throttling.module.ts";
import { STORAGE_PROVIDER, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { createStorageProvider } from "../attachments/storage/storage.factory.ts";
import { PatientSheetsController } from "./patient-sheets.controller.ts";
import { PublicSheetsController } from "./public-sheets.controller.ts";

@Module({
  imports: [ThrottlingModule],
  controllers: [PatientSheetsController, PublicSheetsController],
  providers: [{ provide: STORAGE_PROVIDER, useFactory: (): StorageProvider => createStorageProvider() }],
})
export class PatientSheetsModule {}

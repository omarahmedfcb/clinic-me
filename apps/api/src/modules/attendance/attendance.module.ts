// ATTENDANCE-DESIGN v2: staff attendance and salaries, the second module of release 2. Faces and selfies sit on the attachments' storage
// provider, so the backup and the drill cover them; a salary payment writes its row into the expense ledger.
import { Module } from "@nestjs/common";
import { STORAGE_PROVIDER, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { createStorageProvider } from "../attachments/storage/storage.factory.ts";
import { AttendanceController } from "./attendance.controller.ts";
import { SalariesController } from "./salaries.controller.ts";
import { StaffLinkController } from "./staff-link.controller.ts";

@Module({
  controllers: [AttendanceController, SalariesController, StaffLinkController],
  providers: [{ provide: STORAGE_PROVIDER, useFactory: (): StorageProvider => createStorageProvider() }],
})
export class AttendanceModule {}

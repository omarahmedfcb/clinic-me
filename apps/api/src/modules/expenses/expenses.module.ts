// EXPENSES-DESIGN: the expense ledger. Its bills sit on the same storage provider the attachments use, so the backup and the drill cover them.
import { Module } from "@nestjs/common";
import { STORAGE_PROVIDER, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { createStorageProvider } from "../attachments/storage/storage.factory.ts";
import { ExpensesController } from "./expenses.controller.ts";

@Module({
  controllers: [ExpensesController],
  providers: [{ provide: STORAGE_PROVIDER, useFactory: (): StorageProvider => createStorageProvider() }],
})
export class ExpensesModule {}

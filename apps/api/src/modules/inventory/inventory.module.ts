// INVENTORY-DESIGN: the clinic's consumables, the third module of release 2. Invoice photos sit on the attachments' storage provider, so
// the backup and the drill cover them; a purchase invoice writes its row into the expense ledger.
import { Module } from "@nestjs/common";
import { STORAGE_PROVIDER, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { createStorageProvider } from "../attachments/storage/storage.factory.ts";
import { ConsumablesController } from "./consumables.controller.ts";
import { InventoryController } from "./inventory.controller.ts";
import { PurchasesController } from "./purchases.controller.ts";

@Module({
  controllers: [InventoryController, PurchasesController, ConsumablesController],
  providers: [{ provide: STORAGE_PROVIDER, useFactory: (): StorageProvider => createStorageProvider() }],
})
export class InventoryModule {}

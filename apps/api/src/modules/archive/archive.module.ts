// LOCAL-ARCHIVE-DESIGN: large studies kept on the doctor's own computer, the fourth module of release 2. The server holds the record
// only, so this module has no storage provider: there is nothing to store.
import { Module } from "@nestjs/common";
import { ArchiveController } from "./archive.controller.ts";
import { ArchiveIndexController } from "./archive-index.controller.ts";

@Module({ controllers: [ArchiveController, ArchiveIndexController] })
export class ArchiveModule {}

import { Inject, Module, type OnApplicationBootstrap } from "@nestjs/common";
import type { StorageProvider } from "../attachments/storage/storage-provider.ts";
import { OperatorMessagesController } from "./operator-messages.controller.ts";
import { TeamAttachmentsController } from "./team-attachments.controller.ts";
import { createTeamStore, TEAM_STORE } from "./team-store.ts";
import { TeamThreadsController } from "./team-threads.controller.ts";

// G2b: the team store is built and proven writable at boot, so a missing or shared root stops the service, not the first upload.
@Module({
  controllers: [OperatorMessagesController, TeamThreadsController, TeamAttachmentsController],
  providers: [{ provide: TEAM_STORE, useFactory: (): StorageProvider => createTeamStore() }],
})
export class OperatorMessagesModule implements OnApplicationBootstrap {
  constructor(@Inject(TEAM_STORE) private readonly store: StorageProvider) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.store.assertUsable();
  }
}

import { Module } from "@nestjs/common";
import { STORAGE_PROVIDER, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { createStorageProvider } from "../attachments/storage/storage.factory.ts";
import { PlatformBuildController } from "./platform-build.controller.ts";
import { PlatformSubscriptionController } from "./platform-subscription.controller.ts";
import { PlatformSubscriptionPassController } from "./platform-subscription-pass.controller.ts";
import { PlatformClientFileController } from "./platform-client-file.controller.ts";
import { PlatformBranchGracesController } from "./platform-branch-graces.controller.ts";
import { PlatformBranchLimitController } from "./platform-branch-limit.controller.ts";
import { PlatformBranchRequestsController } from "./platform-branch-requests.controller.ts";
import { PlatformDoctorLimitController } from "./platform-doctor-limit.controller.ts";
import { PlatformDoctorLimitRequestsController } from "./platform-doctor-limit-requests.controller.ts";
import { PlatformSpecialtyFieldsController } from "./platform-specialty-fields.controller.ts";
import { PlatformMessagesController } from "./platform-messages.controller.ts";
import { PlatformMessageFilesController } from "./platform-message-files.controller.ts";
import { PlatformSupportSessionsController } from "./platform-support-sessions.controller.ts";
import { PlatformTeamThreadsController } from "./platform-team-threads.controller.ts";
import { PlatformTeamAttachmentsController } from "./platform-team-attachments.controller.ts";
import { createTeamStore, TEAM_STORE } from "../operator-messages/team-store.ts";
import { PlatformClinicListController } from "./platform-clinic-list.controller.ts";
import { PlatformClinicsController } from "./platform-clinics.controller.ts";
import { PlatformOperatorsController } from "./platform-operators.controller.ts";
import { PlatformController } from "./platform.controller.ts";

/**
 * The same storage seam the attachments module wires, declared again here rather than exported from
 * there: a provider token is module-scoped in Nest, and importing `AttachmentsModule` for it would
 * pull the clinic's attachment routes into the operator's module graph. One factory each, one
 * environment variable, and the day this moves to S3 both files change together.
 */
@Module({
  controllers: [
    PlatformController,
    PlatformClinicsController,
    PlatformClinicListController,
    PlatformBranchRequestsController,
    PlatformBranchGracesController,
    PlatformBranchLimitController,
    PlatformDoctorLimitController,
    PlatformDoctorLimitRequestsController,
    PlatformSpecialtyFieldsController,
    PlatformMessagesController,
    PlatformMessageFilesController,
    PlatformSupportSessionsController,
    PlatformTeamThreadsController,
    PlatformTeamAttachmentsController,
    PlatformOperatorsController,
    PlatformClientFileController,
    PlatformBuildController,
    PlatformSubscriptionController,
    PlatformSubscriptionPassController,
  ],
  providers: [
    {
      provide: STORAGE_PROVIDER,
      useFactory: (): StorageProvider => createStorageProvider(),
    },
    { provide: TEAM_STORE, useFactory: (): StorageProvider => createTeamStore() },
  ],
})
export class PlatformModule {}

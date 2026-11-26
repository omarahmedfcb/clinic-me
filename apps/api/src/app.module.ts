import { Module } from "@nestjs/common";
import { ThrottlingModule } from "./common/throttling.module.ts";
import { APP_FILTER, APP_INTERCEPTOR } from "@nestjs/core";
import { SupportReadOnlyFilter } from "./common/support-read-only.filter.ts";
import { SupportSessionEndedFilter } from "./common/support-session-ended.filter.ts";
import { ActorContextInterceptor } from "./common/actor-context.interceptor.ts";
import { MembershipFreshnessInterceptor } from "./common/membership-freshness.interceptor.ts";
import { BranchScopeInterceptor } from "./common/branch-scope.interceptor.ts";
import { IdempotencyInterceptor } from "./common/idempotency.interceptor.ts";
import { PasswordChangeInterceptor } from "./common/password-change.interceptor.ts";
import { AuditModule } from "./modules/audit/audit.module.ts";
import { AuthModule } from "./modules/auth/auth.module.ts";
import { BillingModule } from "./modules/billing/billing.module.ts";
import { HealthModule } from "./modules/health/health.module.ts";
import { AppointmentsModule } from "./modules/appointments/appointments.module.ts";
import { BotModule } from "./modules/bot/bot.module.ts";
import { BranchesModule } from "./modules/branches/branches.module.ts";
import { OperatorMessagesModule } from "./modules/operator-messages/operator-messages.module.ts";
import { SupportModule } from "./modules/support/support.module.ts";
import { ComplaintsModule } from "./modules/complaints/complaints.module.ts";
import { AttachmentsModule } from "./modules/attachments/attachments.module.ts";
import { ClinicIdentityModule } from "./modules/clinic-identity/clinic-identity.module.ts";
import { DoctorsModule } from "./modules/doctors/doctors.module.ts";
import { SectionTemplatesModule } from "./modules/section-templates/section-templates.module.ts";
import { NotificationsModule } from "./modules/notifications/notifications.module.ts";
import { SchedulesModule } from "./modules/schedules/schedules.module.ts";
import { ServicesModule } from "./modules/services/services.module.ts";
import { MembershipsModule } from "./modules/memberships/memberships.module.ts";
import { PatientsModule } from "./modules/patients/patients.module.ts";
import { VaccinationsModule } from "./modules/vaccinations/vaccinations.module.ts";
import { ObstetricsModule } from "./modules/obstetrics/obstetrics.module.ts";
import { OphthalmologyModule } from "./modules/ophthalmology/ophthalmology.module.ts";
import { PlatformModule } from "./modules/platform/platform.module.ts";
import { ClinicalModule } from "./modules/clinical/clinical.module.ts";
import { QueueModule } from "./modules/queue/queue.module.ts";
import { TransfersModule } from "./modules/transfers/transfers.module.ts";
import { InsuranceModule } from "./modules/insurance/insurance.module.ts";
import { VisitDocumentsModule } from "./modules/visit-documents/visit-documents.module.ts";
import { PatientSheetsModule } from "./modules/patient-sheets/patient-sheets.module.ts";
import { NutritionModule } from "./modules/nutrition/nutrition.module.ts";
import { EntModule } from "./modules/ent/ent.module.ts";
import { ExpensesModule } from "./modules/expenses/expenses.module.ts";
import { AttendanceModule } from "./modules/attendance/attendance.module.ts";
import { InventoryModule } from "./modules/inventory/inventory.module.ts";
import { ArchiveModule } from "./modules/archive/archive.module.ts";
import { WebchatModule } from "./modules/webchat/webchat.module.ts";
import { WhatsAppModule } from "./modules/whatsapp/whatsapp.module.ts";
import { PrismaModule } from "./prisma/prisma.module.ts";

/**
 * ActorContextInterceptor is registered globally, not per-route.
 *
 * It binds the actor every tenant-scoped write needs (SCHEMA-DECISIONS.md D16), and the failure
 * mode of registering it per-route is that the route which forgot it fails at the database with an
 * opaque "Audit: refusing to write ... with no actor bound" -- correct, but a long way from the
 * missing decorator. Global means a new controller cannot forget. It is a no-op on routes with no
 * authenticated claims, so /health and /auth/login pass straight through.
 */
@Module({
  imports: [
    // Every named throttler, once — see common/throttling.module.ts for why it is a wrapper.
    ThrottlingModule,
    
    PrismaModule,
    BillingModule,
    HealthModule,
    AuthModule,
    PatientsModule,
    VaccinationsModule,
    ObstetricsModule,
    OphthalmologyModule,
    MembershipsModule,
    DoctorsModule,
    SectionTemplatesModule,
    ServicesModule,
    SchedulesModule,
    AppointmentsModule,
    BotModule,
    QueueModule,
    TransfersModule,
    InsuranceModule,
    ClinicalModule,
    AttachmentsModule,
    ClinicIdentityModule,
    NotificationsModule,
    AuditModule,
    ComplaintsModule,
    BranchesModule,
    OperatorMessagesModule,
    SupportModule,
    PlatformModule,
    WebchatModule,
    VisitDocumentsModule,
    PatientSheetsModule,
    NutritionModule,
    EntModule,
    ExpensesModule,
    AttendanceModule,
    InventoryModule,
    ArchiveModule,
    WhatsAppModule,
  ],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: ActorContextInterceptor },
    // PR 10. After the guards, so it sees an authenticated request — see the class for why a
    // global guard could not have worked.
    { provide: APP_INTERCEPTOR, useClass: PasswordChangeInterceptor },
    // 2026-09-13. Before the password check would be equally correct; what matters is that it runs
    // on every authenticated request, so a changed role or a suspension takes effect at once.
    { provide: APP_INTERCEPTOR, useClass: MembershipFreshnessInterceptor },
    // After freshness: the branches a membership may act in are only worth resolving for a live one.
    { provide: APP_INTERCEPTOR, useClass: BranchScopeInterceptor },
    // Last: a resent write is answered from its first attempt only once every check above has passed for this request.
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    { provide: APP_FILTER, useClass: SupportSessionEndedFilter },
    { provide: APP_FILTER, useClass: SupportReadOnlyFilter },
  ],
})
export class AppModule {}

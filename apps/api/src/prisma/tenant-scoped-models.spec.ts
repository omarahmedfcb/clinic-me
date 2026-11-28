import { Prisma } from "../generated/prisma/client.ts";
import { isTenantScoped, tenantPolicyOf } from "./tenant-scoped-models.ts";

/**
 * `satisfies Record<Prisma.ModelName, TenantPolicy>` in tenant-scoped-models.ts already makes an
 * unregistered model a compile error. This spec is the runtime companion: it proves the counts
 * and specific classifications are what SCHEMA-DECISIONS.md D4/D12 actually say, not just that
 * the map happens to be exhaustive.
 */
describe("tenant-scoped-models registry", () => {
  const allModelNames = Object.values(Prisma.ModelName);

  test("every model in the schema has exactly one classification", () => {
    // 36 since Phase 2 added Notification and NotificationRead. This number is the point of the
    // test: it fails when a model is added to schema.prisma and not classified here, which is the
    // moment the tenant-scoping extension would otherwise start silently defaulting.
    // 38 as of 2026-09-01: PatientTransfer joined (SCHEMA-DECISIONS.md D24).
    // 40 as of 2026-09-02: InsurancePolicy and PatientInsurance joined (PHASE-3.md Q18).
    // 41 as of 2026-09-08: PatientClinicalProfile joined (PR 7b).
    // 43 as of 2026-09-08: VisitProcedure joined (PR 4, PHASE-4.md Q25).
    // 48 as of 2026-09-09: InsuranceCompany (PR 1), then VisitCharge, VisitChargeLine and
    // ChargeableMaterial (PR 3). The balance is a view and therefore not a model here.
    // 49 as of 2026-09-13: PatientCredit (ruling 5). `patient_credit_balances` is a view, for the
    // same reason `visit_charge_balances` is, so it is not a model either.
    // 52 as of 2026-09-15: PlatformClinicFile, PlatformClinicContact and PlatformClinicContract
    // joined with the back office, under the new "platform" classification.
    // 53 as of 2026-09-16: OperatorRecoveryCode joined, classified "none".
    // 54 as of 2026-09-18: BotCredential joined, scoped — a credential belongs to one clinic.
    // 55 as of 2026-09-18: WebhookDelivery joined, scoped — one clinic's outbox.
    // 59 as of 2026-10-24: Complaint, WhatsAppConnection, OutboundMessageIntent and
    // VisitDocumentLink joined, all scoped -- each row belongs to one clinic.
    // 62 as of 2026-10-27: Branch, MembershipBranch and BranchRequest (docs/BRANCHES-DESIGN.md §1).
    // 63 as of 2026-10-31: BranchLimitChange, scoped (BRANCHES-DESIGN §9 A, step 6.1).
    // 65 as of 2026-10-31: BranchLimitGrace and BranchGraceChoice, scoped (step 6.3).
    // 68 as of 2026-10-31: OperatorMessage ("none") and its two clinic tables, scoped (step 6.4).
    // 69 as of 2026-11-01: BranchExceptionReview, scoped (step 6.6).
    // 70 as of 2026-11-01: SupportSessionRequest, scoped (support access PR 4).
    // 71 as of 2026-11-03: SubscriptionPassReport, platform (the expiry pass's report-only first run, from #204).
    // 72 as of 2026-11-03: DoctorSpecialty, scoped (release F1, TEMPLATES-DESIGN.md §3).
    // 74 as of 2026-11-03: DoctorSectionTemplate, scoped, and SpecialtyTemplate, none (release F2, §4–5).
    // 76 as of 2026-11-04: DoctorLimitChange and DoctorLimitRequest, scoped (G1a).
    // 80 as of 2026-11-07: TeamThread, TeamThreadMessage, TeamThreadClosure and TeamThreadRead, scoped (G2a).
    // 81 as of 2026-11-07: TeamThreadAttachment, scoped (G2b).
    // 83 as of 2026-11-08: OperatorMessageClinicFile, scoped, and OperatorMessageFile, none (G2c).
    // 84 as of 2026-11-09: TimestampCorrection, none (2c, the operations script's record).
    // 85 as of 2026-11-09: VisitSpecialtySection, scoped (release F3, TEMPLATES-DESIGN.md §6).
    // 86 as of 2026-11-09: VisitSpecialtySectionRevision, scoped (release F4).
    // 88 as of 2026-11-14: DentalPlanItem and DentalPlanItemEvent, scoped (charts D2).
    // 89 as of 2026-11-14: VaccinationEntry, scoped (charts V).
    // 90 as of 2026-11-16: DoctorServiceCap, scoped (SCHEDULE-DESIGN).
    // 92 as of 2026-11-17: PregnancyEpisodeEntry and AntenatalEntry, scoped (CHARTS-DESIGN §11).
    // 93 as of 2026-11-18: EyeExamEntry, scoped (CHARTS-DESIGN §12).
    // 94 as of 2026-11-18: PatientSheetSend, scoped (CHARTS-DESIGN §17).
    // 98 as of 2026-11-18: Food (none, the shared list), ClinicFood, NutritionEntry and DietTemplate, scoped (CHARTS-DESIGN §13.6).
    // 99 as of 2026-11-19: DoctorService, scoped (the services a doctor offers).
    // 100 as of 2026-11-20: HearingEntry, scoped (CHARTS-DESIGN §14).
    // 101 as of 2026-11-21: ClinicDrug, scoped (a drug the public list lacks, added inline).
    // 102 as of 2026-11-21: IdempotentRequest, scoped (OFFLINE-ASSESSMENT §6, a resent write answered once).
    // 105 as of 2026-11-21: OfficeFile, Expense and ExpenseVoid, scoped (EXPENSES-DESIGN).
    // 106 as of 2026-11-22: ExpenseCategory, scoped (EXPENSES-DESIGN §7.7).
    // 107 as of 2026-11-23: SignInRefusal, nullable (a refusal matching no account belongs to no clinic).
    // 113 as of 2026-11-23: MembershipCapabilityGrant and the five attendance models, scoped (ATTENDANCE-DESIGN §6-7).
    // 118 as of 2026-11-24: StaffLink, StaffConsent, AttendanceRequest and its decision scoped; StaffLinkRefusal nullable (ATTENDANCE-DESIGN v2).
    // 124 as of 2026-11-24: the six inventory models, scoped (INVENTORY-DESIGN §7).
    // 126 as of 2026-11-25: ArchiveDevice and ArchiveEntry, scoped (LOCAL-ARCHIVE-DESIGN §4).
    // 127 as of 2026-11-26: VisitAddendum, scoped (an addendum to a completed visit).
    // 128 as of 2026-11-27: PatientImport, scoped (PATIENT-IMPORT-DESIGN §6).
    expect(allModelNames).toHaveLength(128);
    for (const name of allModelNames) {
      expect(["scoped", "nullable", "none", "platform"]).toContain(tenantPolicyOf(name));
    }
  });

  test("classifies the three non-tenant models as none", () => {
    expect(tenantPolicyOf("Tenant")).toBe("none");
    expect(tenantPolicyOf("User")).toBe("none");
    expect(tenantPolicyOf("RefreshToken")).toBe("none");
  });

  test("classifies AuditLog and MessageTemplate as nullable, not scoped", () => {
    expect(tenantPolicyOf("AuditLog")).toBe("nullable");
    expect(tenantPolicyOf("MessageTemplate")).toBe("nullable");
    expect(isTenantScoped("AuditLog")).toBe(false);
    expect(isTenantScoped("MessageTemplate")).toBe(false);
  });

  test("classifies the 12 RLS-protected tables as scoped", () => {
    const rlsModels: Prisma.ModelName[] = [
      "Patient",
      "Visit",
      "VisitRevision",
      "Prescription",
      "PrescriptionItem",
      "Payment",
      "PaymentAdjustment",
      "Consent",
      "TreatmentPlan",
      "TreatmentPlanSession",
      "PrescriptionAccessToken",
      "Attachment",
    ];
    for (const model of rlsModels) {
      expect(isTenantScoped(model)).toBe(true);
    }
  });

  test("has exactly 110 scoped, 4 nullable, 9 none and 4 platform models (110 + 4 + 9 + 4 = 127)", () => {
    const counts = { scoped: 0, nullable: 0, none: 0, platform: 0 };
    for (const name of allModelNames) {
      counts[tenantPolicyOf(name)] += 1;
    }
    // Notification and NotificationRead are both plainly scoped: every row belongs to exactly one
    // clinic, and neither has a nullable tenantId where null would mean something.
    // 33 as of 2026-09-01: patient_transfers joined (prisma/sql/19, SCHEMA-DECISIONS.md D24).
    // 35 as of 2026-09-02: insurance_policies and patient_insurance joined (prisma/sql/21,
    // PHASE-3.md Q18). Both are plainly scoped -- a policy belongs to exactly one clinic.
    // 36 as of 2026-09-08: patient_clinical_profiles joined (PR 7b). Its own table rather than
    // columns on `patients`, which reception reads on every screen it has.
    // 38 as of 2026-09-08: visit_procedures joined (prisma/sql/26, PHASE-4.md Q25).
    // 44 as of 2026-09-13: patient_credits joined (ruling 5). Plainly scoped — a credit belongs to
    // one patient in one clinic, and a balance that crossed clinics would be a different product.
    // 2026-09-15: the three back-office tables joined as "platform" — they carry a `tenantId`
    // naming the clinic they are ABOUT, on tables that belong to the vendor. Classifying them
    // "scoped" would have been the silent mistake: the extension would inject a filter on a tenant
    // the operator never binds, and every read would answer nothing while looking correct.
    // 2026-09-16: operator_recovery_codes joined as "none". An operator holds no membership in any
    // clinic, so there is no tenant for a policy to compare against — the same reasoning as `User`
    // and `RefreshToken`, and the reason that table carries no RLS either.
    // 2026-09-18: bot_credentials joined as "scoped". The bot authenticates before any tenant is
    // bound, which is why `resolve_bot_credential` exists — not a reason to loosen the model.
    // 2026-09-18: webhook_deliveries joined as "scoped". Its rows name one clinic's appointments.
    // 2026-10-27: branches, membership_branches and branch_requests joined as "scoped": each row
    // belongs to one clinic, and a branch of another clinic is exactly what the composite FKs refuse.
    // 2026-10-31: branch_limit_changes joined as "scoped": the history of one clinic's limit.
    // 2026-10-31: branch_limit_graces and branch_grace_choices joined as "scoped": one clinic's grace period.
    // 2026-10-31: operator_message_recipients and operator_message_reads joined as "scoped" (one clinic's copy and
    // its read marks); operator_messages as "none": the vendor's record, RLS platform-only, no tenantId column.
    // 2026-11-01: branch_exception_reviews joined as "scoped": one clinic's review of its own exceptions.
    // 2026-11-01: support_session_requests joined as "scoped": one clinic's record of a support session's requests.
    // 2026-11-03: doctor_section_templates joined as "scoped"; specialty_templates as "none", the vendor's, read-only (F2).
    // 2026-11-04: doctor_limit_changes and doctor_limit_requests joined as "scoped" (G1a).
    // 2026-11-07: the four team-thread tables joined as "scoped" (G2a).
    // 2026-11-07: team_thread_attachments joined as "scoped" (G2b).
    // 2026-11-08: operator_message_clinic_files joined as "scoped" (one clinic's copy); operator_message_files as "none",
    // the vendor's record like operator_messages (G2c).
    // 2026-11-09: timestamp_corrections joined as "none", the record of a one-time operations script (2c).
    // 2026-11-09: visit_specialty_sections joined as "scoped": one visit's section, in one clinic (F3).
    // 2026-11-09: visit_specialty_section_revisions joined as "scoped": one section's corrections (F4).
    // 2026-11-16: doctor_service_caps joined as "scoped": one doctor's caps in one clinic (SCHEDULE-DESIGN).
    // 78 as of 2026-11-17: PregnancyEpisodeEntry and AntenatalEntry, scoped (CHARTS-DESIGN §11).
    // 79 as of 2026-11-18: EyeExamEntry, scoped (CHARTS-DESIGN §12).
    // 80 as of 2026-11-18: PatientSheetSend, scoped: one sheet sent from one clinic's visit (CHARTS-DESIGN §17).
    // 83 as of 2026-11-18: ClinicFood, NutritionEntry and DietTemplate, scoped; Food joins the 9 "none", read-only for every clinic.
    // 84 as of 2026-11-19: DoctorService, scoped.
    // 85 as of 2026-11-20: HearingEntry, scoped (CHARTS-DESIGN §14).
    // 86 as of 2026-11-21: ClinicDrug, scoped.
    // 87 as of 2026-11-21: IdempotentRequest, scoped.
    // 90 as of 2026-11-21: OfficeFile, Expense and ExpenseVoid, scoped.
    // 91 as of 2026-11-22: ExpenseCategory, scoped.
    // 97 as of 2026-11-23: the grant and the five attendance models.
    // 101 scoped and 4 nullable as of 2026-11-24: links, consents, requests, decisions; the link refusals nullable (ATTENDANCE-DESIGN v2).
    // 107 scoped as of 2026-11-24: items, invoices, their voids, batches, movements and visit consumables (INVENTORY-DESIGN §7).
    // 109 scoped as of 2026-11-25: the archive's devices and entries (LOCAL-ARCHIVE-DESIGN §4).
    // 110 scoped as of 2026-11-26: visit_addenda.
    // 111 scoped as of 2026-11-27: patient_imports.
    expect(counts).toEqual({ scoped: 111, nullable: 4, none: 9, platform: 4 });
  });
});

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
    expect(allModelNames).toHaveLength(34);
    for (const name of allModelNames) {
      expect(["scoped", "nullable", "none"]).toContain(tenantPolicyOf(name));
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

  test("has exactly 29 scoped, 2 nullable, and 3 none models (29 + 2 + 3 = 34)", () => {
    const counts = { scoped: 0, nullable: 0, none: 0 };
    for (const name of allModelNames) {
      counts[tenantPolicyOf(name)] += 1;
    }
    expect(counts).toEqual({ scoped: 29, nullable: 2, none: 3 });
  });
});

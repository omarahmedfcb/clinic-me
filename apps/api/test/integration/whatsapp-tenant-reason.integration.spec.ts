// The reason the webhook logs for a clinic it will not answer names the clinic and its status, never the operator's
// free-text suspension reason, which can say anything about anyone.
import { randomUUID } from "node:crypto";
import { setClinicSuspension } from "../../src/modules/platform/platform-clinics.ts";
import { resolveTenantWithReason } from "../../src/modules/whatsapp/whatsapp-tenants.ts";
import { withPlatformActor, withTenant } from "../../src/prisma/with-tenant.ts";
import { actorFor, createTestUser, deleteTestUser, makeOperator, seedClinic, teardownClinic, type ClinicFixture } from "./fixtures.ts";

describe("the webhook's reason for a clinic it will not answer", () => {
  let fixture: ClinicFixture;
  let operatorId = "";
  const number = `9${randomUUID().replace(/\D/g, "").slice(0, 12)}`;
  const reason = "Dr. Samir still owes 4,500 for October; do not reactivate before Amir calls him";

  beforeAll(async () => {
    fixture = await seedClinic();
    operatorId = await createTestUser();
    await makeOperator(operatorId);
    await withTenant(fixture.tenantId, actorFor(fixture.userId), (tx) => tx.tenant.update({ where: { id: fixture.tenantId }, data: { whatsappPhoneNumberId: number } }));
    await setClinicSuspension(actorFor(operatorId), fixture.tenantId, { suspended: true, reason });
  });

  afterAll(async () => {
    await setClinicSuspension(actorFor(operatorId), fixture.tenantId, { suspended: false });
    await withPlatformActor(actorFor(operatorId), (tx) => tx.tenant.update({ where: { id: fixture.tenantId }, data: { whatsappPhoneNumberId: null } }));
    await teardownClinic(fixture);
    await deleteTestUser(operatorId);
  });

  test("a suspended clinic is named with its status, and its suspension reason is not in the line", async () => {
    const resolution = await resolveTenantWithReason(number);
    expect(resolution.ok).toBe(false);
    const line = resolution.ok ? "" : resolution.reason;
    expect(line).toContain("CLINIC_NOT_ACTIVE");
    expect(line).toContain("SUSPENDED");
    expect(line).not.toContain("Samir");
    expect(line).not.toContain("4,500");
  });
});

// «المستخدمون» — who has an account in this clinic. Admin only. Every row carries the same actions and opens the one
// person screen (G3); suspend and reactivate, never delete: a staff row is the actor on every audit line they wrote.

import { useCallback, useEffect, useState } from "react";
import { TriangleAlert, UserPlus, Users } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { Modal } from "../../design-system/overlays.tsx";
import { PageHeader } from "../../design-system/PageHeader.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import { useSession } from "../auth/session.tsx";
import { roleLabel } from "../memberships/role-label.ts";
import { PersonDrawer } from "./PersonDrawer.tsx";
import {
  createStaff,
  loadStaff,
  resetStaffPassword,
  setHumanSupport,
  setStaffStatus,
  STAFF_ROLES,
  type StaffMember,
  type StaffRole,
} from "./staff-api.ts";
import { StaffTable } from "./StaffTable.tsx";

interface ShownOnce {
  name: string;
  password: string;
}

export function StaffPage() {
  const { t } = useLocale();
  const { authFetch } = useSession();

  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<StaffRole>("RECEPTIONIST");
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<ShownOnce | null>(null);
  const [failure, setFailure] = useState<{ code: string; params: Record<string, unknown> } | null>(null);

  const refresh = useCallback(async () => {
    setStaff(await loadStaff(authFetch));
  }, [authFetch]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onCreate(): Promise<void> {
    setBusy(true);
    setFailure(null);
    const result = await createStaff(authFetch, { fullName: fullName.trim(), phone: phone.trim(), role });
    setBusy(false);
    if (!result.ok) {
      setFailure({ code: result.code, params: result.params });
      return;
    }
    setCreating(false);
    setFullName("");
    setPhone("");
    if (result.temporaryPassword !== "") {
      setShown({ name: result.member.fullName, password: result.temporaryPassword });
    }
    await refresh();
  }

  async function onStatus(member: StaffMember): Promise<void> {
    setFailure(null);
    const result = await setStaffStatus(authFetch, member.membershipId, member.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE");
    if (!result.ok) return setFailure({ code: result.code, params: result.params });
    await refresh();
  }

  async function onReset(member: StaffMember): Promise<void> {
    setFailure(null);
    const result = await resetStaffPassword(authFetch, member.membershipId);
    if (!result.ok) return setFailure({ code: result.code, params: result.params });
    setShown({ name: member.fullName, password: result.temporaryPassword });
    await refresh();
  }

  async function onHumanSupport(member: StaffMember): Promise<void> {
    setFailure(null);
    const result = await setHumanSupport(authFetch, member.membershipId);
    if (!result.ok) return setFailure({ code: result.code, params: result.params });
    await refresh();
  }

  if (staff === null) return <p className="p-6 text-sm text-ink-muted">{t("staff.loading")}</p>;

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-4" data-testid="staff-page">
      <PageHeader level={1} icon={Users} title={t("staff.title")} actions={
        <Button data-testid="create-staff" icon={<UserPlus size={16} aria-hidden="true" />} onClick={() => setCreating(true)}>{t("staff.create")}</Button>
      } />

      {failure !== null && (
        <p role="alert" className="rounded-card bg-danger-soft px-4 py-2 text-sm text-danger" data-testid="staff-failure">
          {refusalText(failure, t)}
        </p>
      )}

      {!staff.some((member) => member.isHumanSupport) && (
        <p role="status" className="flex items-center gap-2 rounded-card border border-amber/30 bg-amber-soft px-4 py-2 text-sm text-amber-ink" data-testid="human-support-missing">
          <TriangleAlert size={16} aria-hidden="true" className="shrink-0" />
          {t("staff.humanSupport.missing")}
        </p>
      )}

      <Card padded={false} order={0} testId="staff-list">
        {staff.length === 0 ? (
          <EmptyState icon={Users} title={t("staff.empty")} message={t("staff.emptyMessage")}
            action={<Button data-testid="create-staff-empty" onClick={() => setCreating(true)}>{t("staff.create")}</Button>} />
        ) : (
          <StaffTable staff={staff} onEdit={(member) => setOpenId(member.membershipId)} onHumanSupport={(member) => void onHumanSupport(member)}
            onReset={(member) => void onReset(member)} onStatus={(member) => void onStatus(member)} />
        )}
      </Card>

      <Modal
        open={creating}
        onOpenChange={(open) => {
          if (!open) setCreating(false);
        }}
        title={t("staff.create")}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreating(false)}>
              {t("staff.cancel")}
            </Button>
            <Button
              loading={busy}
              disabled={fullName.trim() === "" || phone.trim() === ""}
              data-testid="create-staff-save"
              onClick={() => void onCreate()}
            >
              {t("staff.create")}
            </Button>
          </div>
        }
      >
        <div className="grid gap-3">
          <TextInput label={t("staff.field.name")} required value={fullName} data-testid="staff-name" onChange={(event) => setFullName(event.target.value)} />
          <TextInput label={t("staff.field.phone")} required numeric type="tel" inputMode="tel" value={phone} data-testid="staff-phone" onChange={(event) => setPhone(event.target.value)} />
          <Select
            label={t("staff.field.role")}
            value={role}
            options={STAFF_ROLES.map((value) => ({ value, label: roleLabel(value, t) }))}
            data-testid="staff-role"
            onChange={(event) => setRole(event.target.value as StaffRole)}
          />
          <p className="text-xs text-ink-muted">{t("staff.doctorsElsewhere")}</p>
        </div>
      </Modal>

      <PersonDrawer
        membershipId={openId}
        doctorId={null}
        canManage
        onClose={() => setOpenId(null)}
        onSaved={() => void refresh()}
      />

      <Modal
        open={shown !== null}
        onOpenChange={(open) => {
          if (!open) setShown(null);
        }}
        title={t("staff.temporaryPassword")}
        footer={
          <Button data-testid="dismiss-password" onClick={() => setShown(null)}>
            {t("staff.done")}
          </Button>
        }
      >
        <div className="grid gap-2">
          <p className="text-sm text-ink">{shown?.name}</p>
          <p
            dir="ltr"
            className="numeric select-all rounded-lg bg-surface-sunken px-3 py-2 text-center text-lg font-semibold tracking-widest text-ink"
            data-testid="shown-password"
          >
            {shown?.password}
          </p>
          <p className="text-xs text-warning">{t("staff.shownOnce")}</p>
        </div>
      </Modal>
    </main>
  );
}

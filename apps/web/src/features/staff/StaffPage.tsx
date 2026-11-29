// «المستخدمون» — who has an account in this clinic. Admin only. Every row carries the same actions and opens the one
// person screen (G3); suspend and reactivate, never delete: a staff row is the actor on every audit line they wrote.

import { useCallback, useEffect, useState } from "react";
import { Avatar } from "../../design-system/Avatar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { Modal } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatDate, NUMERIC_DATE } from "../../i18n/time.ts";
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
import { useUserPhoto } from "./use-user-photo.ts";

function StaffAvatar({ member }: { member: StaffMember }) {
  return <Avatar name={member.fullName} src={useUserPhoto(member.membershipId, member.hasPhoto)} size="sm" />;
}

interface ShownOnce {
  name: string;
  password: string;
}

export function StaffPage() {
  const { t, locale } = useLocale();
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

  const columns: Column<StaffMember>[] = [
    {
      key: "name",
      header: t("staff.column.name"),
      render: (row) => (
        <div className="flex items-center gap-2">
          <StaffAvatar member={row} />
          <div className="flex flex-col">
            <span className="font-medium">{row.fullName}</span>
            {row.mustChangePassword && (
              <span className="text-xs text-warning" data-testid={`pending-${row.membershipId}`}>
                {t("staff.pendingPassword")}
              </span>
            )}
          </div>
        </div>
      ),
    },
    {
      key: "phone",
      header: t("staff.column.phone"),
      render: (row) => (
        <span dir="ltr" className="numeric">
          {row.phoneE164}
        </span>
      ),
    },
    {
      key: "role",
      header: t("staff.column.role"),
      render: (row) => (
        <div className="flex flex-col items-start gap-1">
          <span>{roleLabel(row.role, t)}</span>
          {row.doctorId !== null && row.role !== "DOCTOR" && (
            <span className="text-xs text-ink-muted" data-testid={`practises-${row.membershipId}`}>{t("staff.person.practisingBadge")}</span>
          )}
          {row.isHumanSupport && (
            <span
              className="inline-flex w-fit rounded-full bg-success-soft px-2 py-0.5 text-xs text-success"
              data-testid={`human-support-${row.membershipId}`}
            >
              {t("staff.humanSupport.badge")}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: t("staff.column.status"),
      render: (row) => (
        <span
          className={
            row.status === "ACTIVE"
              ? "inline-flex w-fit rounded-full bg-success-soft px-2 py-0.5 text-xs text-success"
              : "inline-flex w-fit rounded-full bg-surface-sunken px-2 py-0.5 text-xs text-ink-muted"
          }
        >
          {t(row.status === "ACTIVE" ? "staff.active" : "staff.suspended")}
        </span>
      ),
    },
    {
      key: "lastLogin",
      header: t("staff.column.lastLogin"),
      render: (row) => (
        <span className="numeric text-xs text-ink-muted">
          {row.lastLoginAt === null ? t("staff.neverSignedIn") : formatDate(row.lastLoginAt, locale, NUMERIC_DATE)}
        </span>
      ),
    },
    {
      key: "actions",
      header: t("staff.column.actions"),
      align: "end",
      render: (row) => (
        <div className="flex justify-end gap-2">
          {row.role !== "AI_AGENT" && (
            <Button size="sm" variant="secondary" data-testid={`edit-${row.membershipId}`} onClick={() => setOpenId(row.membershipId)}>
              {t("staff.edit")}
            </Button>
          )}
          {row.role === "RECEPTIONIST" && row.status === "ACTIVE" && !row.isHumanSupport && (
            <Button size="sm" variant="secondary" data-testid={`set-human-support-${row.membershipId}`} onClick={() => void onHumanSupport(row)}>
              {t("staff.humanSupport.set")}
            </Button>
          )}
          {row.canResetPassword && (
            <Button size="sm" variant="secondary" data-testid={`reset-${row.membershipId}`} onClick={() => void onReset(row)}>
              {t("staff.resetPassword")}
            </Button>
          )}
          <Button size="sm" variant="secondary" data-testid={`status-${row.membershipId}`} onClick={() => void onStatus(row)}>
            {t(row.status === "ACTIVE" ? "staff.suspend" : "staff.reactivate")}
          </Button>
        </div>
      ),
    },
  ];

  if (staff === null) return <p className="p-6 text-sm text-ink-muted">{t("staff.loading")}</p>;

  return (
    <main className="mx-auto max-w-4xl" data-testid="staff-page">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-lg font-semibold text-ink">{t("staff.title")}</h1>
        <Button data-testid="create-staff" onClick={() => setCreating(true)}>
          {t("staff.create")}
        </Button>
      </div>

      {failure !== null && (
        <p role="alert" className="mb-3 text-xs text-danger" data-testid="staff-failure">
          {refusalText(failure, t)}
        </p>
      )}

      {!staff.some((member) => member.isHumanSupport) && (
        <p role="status" className="mb-3 text-xs text-warning" data-testid="human-support-missing">
          {t("staff.humanSupport.missing")}
        </p>
      )}

      <Card>
        {staff.length === 0 ? (
          <EmptyState title={t("staff.empty")} message={t("staff.emptyMessage")}
            action={<Button data-testid="create-staff-empty" onClick={() => setCreating(true)}>{t("staff.create")}</Button>} />
        ) : (
          <DataTable columns={columns} rows={staff} rowKey={(row) => row.membershipId} />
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

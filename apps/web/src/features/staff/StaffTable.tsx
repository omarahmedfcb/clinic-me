// DESIGN-SYSTEM.md v2 stage 3b: «المستخدمون» as a banded table: each person's photo (initials as the fallback), their role with
// its badges, the status as a pill and the row's actions inline; split from StaffPage for the 300-line limit.
import { Avatar } from "../../design-system/Avatar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { DataTable, type Column } from "../../design-system/display.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatDate, NUMERIC_DATE } from "../../i18n/time.ts";
import { cx } from "../../lib/cx.ts";
import { roleLabel } from "../memberships/role-label.ts";
import type { StaffMember } from "./staff-api.ts";
import { useUserPhoto } from "./use-user-photo.ts";

function StaffAvatar({ member }: { member: StaffMember }) {
  return <Avatar name={member.fullName} src={useUserPhoto(member.membershipId, member.hasPhoto)} size="md" />;
}

const PILL = "inline-flex w-fit items-center rounded-full px-2.5 py-0.5 text-xs font-semibold";

export function StaffTable({ staff, onEdit, onHumanSupport, onReset, onStatus }: {
  staff: StaffMember[]; onEdit: (member: StaffMember) => void; onHumanSupport: (member: StaffMember) => void;
  onReset: (member: StaffMember) => void; onStatus: (member: StaffMember) => void;
}) {
  const { t, locale } = useLocale();
  const columns: Column<StaffMember>[] = [
    { key: "name", header: t("staff.column.name"), render: (row) => (
      <div className="flex items-center gap-3">
        <StaffAvatar member={row} />
        <div className="flex min-w-0 flex-col">
          <bdi className="font-semibold text-ink">{row.fullName}</bdi>
          {row.mustChangePassword && <span className="text-xs text-warning" data-testid={`pending-${row.membershipId}`}>{t("staff.pendingPassword")}</span>}
        </div>
      </div>
    ) },
    { key: "phone", header: t("staff.column.phone"), render: (row) => <span dir="ltr" className="numeric">{row.phoneE164}</span> },
    { key: "role", header: t("staff.column.role"), render: (row) => (
      <div className="flex flex-col items-start gap-1">
        <span>{roleLabel(row.role, t)}</span>
        {row.doctorId !== null && row.role !== "DOCTOR" && (
          <span className="text-xs text-ink-muted" data-testid={`practises-${row.membershipId}`}>{t("staff.person.practisingBadge")}</span>
        )}
        {row.isHumanSupport && (
          <span className={cx(PILL, "bg-success-soft text-success")} data-testid={`human-support-${row.membershipId}`}>{t("staff.humanSupport.badge")}</span>
        )}
      </div>
    ) },
    { key: "status", header: t("staff.column.status"), render: (row) => (
      <span data-testid={`status-pill-${row.membershipId}`}
        className={cx(PILL, row.status === "ACTIVE" ? "bg-success-soft text-success" : "border border-border-strong text-ink-muted")}>
        {t(row.status === "ACTIVE" ? "staff.active" : "staff.suspended")}
      </span>
    ) },
    { key: "lastLogin", header: t("staff.column.lastLogin"), render: (row) => (
      <span className="numeric text-xs text-ink-muted">{row.lastLoginAt === null ? t("staff.neverSignedIn") : formatDate(row.lastLoginAt, locale, NUMERIC_DATE)}</span>
    ) },
    { key: "actions", header: t("staff.column.actions"), align: "end", render: (row) => (
      <div className="flex flex-wrap justify-end gap-2">
        {row.role !== "AI_AGENT" && (
          <Button size="sm" variant="secondary" data-testid={`edit-${row.membershipId}`} onClick={() => onEdit(row)}>{t("staff.edit")}</Button>
        )}
        {row.role === "RECEPTIONIST" && row.status === "ACTIVE" && !row.isHumanSupport && (
          <Button size="sm" variant="secondary" data-testid={`set-human-support-${row.membershipId}`} onClick={() => onHumanSupport(row)}>{t("staff.humanSupport.set")}</Button>
        )}
        {row.canResetPassword && (
          <Button size="sm" variant="secondary" data-testid={`reset-${row.membershipId}`} onClick={() => onReset(row)}>{t("staff.resetPassword")}</Button>
        )}
        <Button size="sm" variant="secondary" data-testid={`status-${row.membershipId}`} onClick={() => onStatus(row)}>
          {t(row.status === "ACTIVE" ? "staff.suspend" : "staff.reactivate")}
        </Button>
      </div>
    ) },
  ];
  return <DataTable banded columns={columns} rows={staff} rowKey={(row) => row.membershipId} caption={t("staff.title")} />;
}

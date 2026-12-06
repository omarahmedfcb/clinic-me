// G3: one edit screen per person, from the users and doctors lists alike: the user's fields and the doctor record's, saved
// together. Roles: a doctor becomes an admin and keeps the record; nobody holding one becomes reception.
import { useCallback, useEffect, useState } from "react";
import { Stethoscope } from "lucide-react";
import { Avatar } from "../../design-system/Avatar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { Drawer } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import { useSession } from "../auth/session.tsx";
import { SalaryRevocation } from "../attendance/SalaryRevocation.tsx";
import { PurchaseGrant } from "../inventory/PurchaseGrant.tsx";
import { DoctorFields, useDoctorForm } from "../doctors/DoctorFields.tsx";
import { DoctorLimitRequest } from "../doctors/DoctorLimitRequest.tsx";
import { DoctorServicesFields, useDoctorServices } from "../schedules/DoctorServicesSection.tsx";
import { createDoctor, loadDoctor, updateDoctor, writeFailureText, type Doctor } from "../doctors/doctors-api.ts";
import { roleLabel } from "../memberships/role-label.ts";
import { ImageField } from "../settings/ImageField.tsx";
import { loadStaff, loadUserPhoto, removeUserPhoto, updateStaff, uploadUserPhoto, type StaffMember, type StaffRole } from "./staff-api.ts";
import { announcePhotoChanged, useUserPhoto } from "./use-user-photo.ts";
import { NewDoctorRecord, useNewDoctorRecord } from "./NewDoctorRecord.tsx";

interface Props {
  membershipId: string | null;
  doctorId: string | null;
  canManage: boolean;
  onClose: () => void;
  onSaved: () => void;
}

function PersonHeading({ member }: { member: StaffMember }) {
  const { t } = useLocale();
  return (
    <div className="flex items-center gap-3 rounded-card bg-surface-sunken/60 px-3 py-3" data-testid="person-heading">
      <Avatar name={member.fullName} src={useUserPhoto(member.membershipId, member.hasPhoto)} size="header" />
      <span className="min-w-0">
        <bdi className="block truncate font-heading text-lg font-bold text-ink">{member.fullName}</bdi>
        <span className="block text-sm text-ink-muted">{roleLabel(member.role, t)}</span>
      </span>
    </div>
  );
}

export function roleChoices(member: StaffMember): string[] {
  const base: string[] = member.doctorId === null ? ["RECEPTIONIST", "ADMIN"] : ["ADMIN"];
  return base.includes(member.role) ? base : [member.role, ...base];
}

export function PersonDrawer({ membershipId, doctorId, canManage, onClose, onSaved }: Props) {
  const { t } = useLocale();
  const { me, authFetch } = useSession();
  const [member, setMember] = useState<StaffMember | null>(null);
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [limit, setLimit] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const form = useDoctorForm(doctor);
  const record = useNewDoctorRecord();
  const manageServices = me.permissions["doctorSchedules.manage"] === "full";
  const services = useDoctorServices(authFetch, manageServices ? (doctor?.id ?? null) : null);

  const load = useCallback(async (): Promise<void> => {
    if (membershipId === null) return;
    const found = canManage ? ((await loadStaff(authFetch)).find((row) => row.membershipId === membershipId) ?? null) : null;
    setMember(found);
    if (found !== null) {
      setFullName(found.fullName);
      setPhone(found.phoneE164);
      setRole(found.role);
    }
    const id = found?.doctorId ?? doctorId;
    setDoctor(id === null ? null : await loadDoctor(authFetch, id));
  }, [authFetch, canManage, doctorId, membershipId]);

  useEffect(() => {
    setError(null);
    setLimit(null);
    setSaved(false);
    record.reset();
    void load();
  }, [load, record.reset]);

  const roleFixed = member === null || member.role === "OWNER" || member.role === "AI_AGENT" || member.userId === me.user.id;
  const mayPractise = member !== null && doctor === null && ["ADMIN", "OWNER", "DOCTOR"].includes(member.role);
  const ready = member === null || (fullName.trim() !== "" && phone.trim() !== "" && (doctor === null || form.valid) && (!record.on || record.valid) && (services.loaded == null || services.ticked.size > 0));

  async function save(): Promise<void> {
    if (member === null || !ready || busy) return;
    setBusy(true);
    setError(null);
    setLimit(null);
    setSaved(false);
    try {
      const person = {
        ...(fullName.trim() === member.fullName ? {} : { fullName: fullName.trim() }),
        ...(phone.trim() === member.phoneE164 ? {} : { phone: phone.trim() }),
        ...(!roleFixed && role !== member.role ? { role: role as StaffRole } : {}),
      };
      if (Object.keys(person).length > 0) {
        const result = await updateStaff(authFetch, member.membershipId, person);
        if (!result.ok) return setError(refusalText(result, t));
      }
      const patch = form.patch();
      if (doctor !== null && Object.keys(patch).length > 0) {
        const result = await updateDoctor(authFetch, doctor.id, patch);
        if (!result.ok) return setError(writeFailureText(result, t));
      }
      // Ruled 2026-11-20: the drawer's one save carries the ticked services, which it once left to a second button nobody pressed.
      if (doctor !== null && services.dirty) {
        const result = await services.save();
        if (!result.ok) return setError(refusalText(result.refusal, t));
      }
      if (doctor === null && record.on) {
        const result = await createDoctor(authFetch, { membershipId: member.membershipId, ...record.values() });
        if (!result.ok) {
          setLimit(result.code === "DOCTOR_LIMIT_REACHED" && typeof result.params?.["limit"] === "number" ? result.params["limit"] : null);
          return setError(writeFailureText(result, t));
        }
        record.reset();
      }
      setSaved(true);
      onSaved();
      await load();
    } finally {
      setBusy(false);
    }
  }

  const heading = member?.fullName ?? (doctor === null ? "" : `${doctor.title} ${doctor.fullName}`);
  return (
    <Drawer
      open={membershipId !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={heading}
      footer={
        canManage ? (
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>{t("staff.cancel")}</Button>
            <Button disabled={!ready} loading={busy} data-testid="person-save" onClick={() => void save()}>{t("staff.save")}</Button>
          </div>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4" data-testid="person-drawer">
        {error !== null && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" data-testid="person-error">{error}</p>}
        {limit !== null && <DoctorLimitRequest limit={limit} />}
        {saved && <p role="status" className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success">{t("doctors.detail.saved")}</p>}

        {member !== null && (
          <>
            <PersonHeading member={member} />
            <TextInput label={t("staff.field.name")} required value={fullName} data-testid="person-name" onChange={(e) => setFullName(e.target.value)} />
            <TextInput label={t("staff.field.phone")} required numeric type="tel" inputMode="tel" value={phone} data-testid="person-phone" onChange={(e) => setPhone(e.target.value)} />
            <p className="text-xs text-ink-muted">{t("staff.phoneIsLogin")}</p>
            {roleFixed ? (
              <div className="grid gap-1">
                <span className="text-xs text-ink-muted">{t("staff.field.role")}</span>
                <p className="text-sm text-ink" data-testid="person-role-fixed">{roleLabel(member.role, t)}</p>
                <span className="text-xs text-ink-subtle">
                  {member.userId === me.user.id ? t("refusal.SELF_ROLE_CHANGE") : member.role === "AI_AGENT" ? t("refusal.NOT_EDITABLE_HERE") : t("staff.ownerRoleFixed")}
                </span>
              </div>
            ) : (
              <>
                <Select label={t("staff.field.role")} value={role} data-testid="person-role" options={roleChoices(member).map((value) => ({ value, label: roleLabel(value, t) }))} onChange={(e) => setRole(e.target.value)} />
                {doctor !== null && <p className="text-xs text-ink-muted">{t("staff.person.keepsRecord")}</p>}
              </>
            )}
            {me.role === "OWNER" && member.role === "ADMIN" && member.status === "ACTIVE" ? <SalaryRevocation authFetch={authFetch} membershipId={member.membershipId} /> : null}
            {(me.role === "OWNER" || me.role === "ADMIN") && member.role === "RECEPTIONIST" && member.status === "ACTIVE" ? <PurchaseGrant authFetch={authFetch} membershipId={member.membershipId} /> : null}
            <ImageField label={t("staff.photo")} testId="person-photo" present={member.hasPhoto} load={() => loadUserPhoto(authFetch, member.membershipId)} upload={(file) => uploadUserPhoto(authFetch, member.membershipId, file)} remove={() => removeUserPhoto(authFetch, member.membershipId)} onChanged={() => { announcePhotoChanged(member.membershipId); void load(); }} />
          </>
        )}

        {doctor !== null && (
          <>
            <p className="mt-2 flex items-center gap-2 border-t border-border pt-4 font-heading text-base font-bold text-ink">
              <Stethoscope size={18} strokeWidth={1.75} aria-hidden="true" className="text-primary" />{t("staff.person.doctorSection")}
            </p>
            <DoctorFields doctor={doctor} form={form} canManage={canManage} onImagesChanged={() => void load()} />
            {manageServices && services.loaded !== undefined && (
              <>
                <p className="mt-2 text-sm font-semibold text-ink">{t("doctorServices.title")}</p>
                <DoctorServicesFields state={services} readOnly={!canManage} />
              </>
            )}
          </>
        )}
        {canManage && mayPractise && <NewDoctorRecord record={record} />}
      </div>
    </Drawer>
  );
}

// G3: an admin or owner gains a doctor record and keeps the role (release D), counted in the clinic's doctor allowance.
// Off until somebody ticks it: the person configuring a clinic is never assumed to practise in it.
import { useCallback, useState } from "react";
import { TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";

export function useNewDoctorRecord() {
  const [on, setOn] = useState(false);
  const [title, setTitle] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const reset = useCallback(() => {
    setOn(false);
    setTitle("");
    setSpecialty("");
    setLicenseNumber("");
  }, []);
  const valid = title.trim() !== "" && specialty.trim() !== "" && licenseNumber.trim() !== "";
  const values = () => ({ title: title.trim(), specialty: specialty.trim(), licenseNumber: licenseNumber.trim() });
  return { on, setOn, title, setTitle, specialty, setSpecialty, licenseNumber, setLicenseNumber, reset, valid, values };
}

export function NewDoctorRecord({ record }: { record: ReturnType<typeof useNewDoctorRecord> }) {
  const { t } = useLocale();
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border px-3 py-3" data-testid="new-doctor-record">
      <label className="flex items-start gap-2 text-sm text-ink">
        <input type="checkbox" className="mt-1" data-testid="person-practises" checked={record.on} onChange={(e) => record.setOn(e.target.checked)} />
        <span className="flex flex-col gap-0.5">
          <span>{t("staff.person.practises")}</span>
          <span className="text-xs text-ink-muted">{t("staff.person.practisesHint")}</span>
        </span>
      </label>
      {record.on && (
        <>
          <TextInput label={t("doctors.field.title")} hint={t("doctors.field.titleHint")} required value={record.title} data-testid="new-doctor-title" onChange={(e) => record.setTitle(e.target.value)} />
          <TextInput label={t("doctors.field.specialty")} required value={record.specialty} data-testid="new-doctor-specialty" onChange={(e) => record.setSpecialty(e.target.value)} />
          <TextInput label={t("doctors.field.license")} numeric required value={record.licenseNumber} data-testid="new-doctor-license" onChange={(e) => record.setLicenseNumber(e.target.value)} />
        </>
      )}
    </div>
  );
}

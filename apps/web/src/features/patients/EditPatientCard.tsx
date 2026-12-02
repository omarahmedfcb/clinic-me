// Reception editing the record it already reads — Q42. Personal and contact details only.
// Nothing clinical is reachable from here: `patients` carries no clinical column, by design.

import { useEffect, useState } from "react";
import { Save, UserPen } from "lucide-react";
import { ActionBar } from "../../design-system/ActionBar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import {
  EMPTY_BIRTH_DATE,
  isoFromParts,
  partsFromIso,
  type BirthDateParts,
  type BirthDateProblem,
} from "../../domain/birth-date.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { BirthDateField } from "./BirthDateField.tsx";
import { refusalText } from "../platform/refusal-text.ts";
import { updatePatient, type FieldRefusal, type PatientProfile } from "./patients-api.ts";

type AuthFetch =(path: string, init?: RequestInit) => Promise<Response>;

interface Props {
  authFetch: AuthFetch;
  patient: PatientProfile;
  onSaved: () => void;
  onCancel: () => void;
}

export function EditPatientCard({ authFetch, patient, onSaved, onCancel }: Props) {
  const { t } = useLocale();
  const [fullNameAr, setFullNameAr] = useState(patient.fullNameAr);
  const [fullNameEn, setFullNameEn] = useState(patient.fullNameEn ?? "");
  const [phoneE164, setPhoneE164] = useState(patient.phoneE164);
  const [secondaryPhone, setSecondaryPhone] = useState(patient.secondaryPhone ?? "");
  const [gender, setGender] = useState(patient.gender ?? "");
  const [nationalId, setNationalId] = useState(patient.nationalId ?? "");
  const [address, setAddress] = useState(patient.address ?? "");
  const [dobParts, setDobParts] = useState<BirthDateParts>(EMPTY_BIRTH_DATE);
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [dobProblem, setDobProblem] = useState<BirthDateProblem | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<FieldRefusal | null>(null);

  useEffect(() => {
    setDobParts(partsFromIso(patient.dateOfBirth));
  }, [patient.dateOfBirth]);

  useEffect(() => {
    const parsed = isoFromParts(dobParts, new Date());
    setDobProblem(parsed.ok ? null : parsed.problem);
    setDateOfBirth(parsed.ok ? parsed.iso : "");
  }, [dobParts]);

  async function save(): Promise<void> {
    setSaving(true);
    setError(null);
    setRefusal(null);
    // `""` means "clear it", which is `null` on the wire and is not the same as omitting the key.
    // The badge is derived from what is stored, so completing these fields clears it by itself.
    const result = await updatePatient(authFetch, patient.id, {
      fullNameAr,
      fullNameEn: fullNameEn.trim() === "" ? null : fullNameEn,
      phoneE164,
      secondaryPhone: secondaryPhone.trim() === "" ? null : secondaryPhone,
      gender: gender === "" ? null : gender,
      ...(dateOfBirth === "" || dateOfBirth === patient.dateOfBirth?.slice(0, 10) ? {} : { dateOfBirth }),
      nationalId: nationalId.trim() === "" ? null : nationalId,
      address: address.trim() === "" ? null : address,
    });
    setSaving(false);
    if (result.ok) {
      onSaved();
      return;
    }
    // Same rule as intake: a refusal that names a field belongs on that control, and the message
    // above it stays the fallback for the ones that do not name one.
    if (result.refusal?.field != null) {
      setRefusal(result.refusal);
      return;
    }
    setError(result.message);
  }

  const fieldError = (name: string): string | undefined =>
    refusal?.field === name ? refusalText(t, refusal.code, { field: name }) : undefined;

  return (
    <>
    <Card title={t("patients.detail.edit")} icon={UserPen} order={0}>
      <div className="grid gap-4 md:grid-cols-2" data-testid="edit-patient">
        {error !== null && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger md:col-span-2">
            {error}
          </p>
        )}

        <TextInput
          label={t("intake.field.fullNameAr")}
          required
          value={fullNameAr}
          onChange={(event) => setFullNameAr(event.target.value)}
        />
        <TextInput
          label={t("intake.field.fullNameEn")}
          value={fullNameEn}
          onChange={(event) => setFullNameEn(event.target.value)}
        />
        <TextInput
          label={t("intake.field.phone")}
          numeric
          type="tel"
          inputMode="tel"
          required
          value={phoneE164}
          error={fieldError("phoneE164")}
          onChange={(event) => setPhoneE164(event.target.value)}
        />
        <TextInput
          label={t("intake.field.secondaryPhone")}
          numeric
          type="tel"
          inputMode="tel"
          value={secondaryPhone}
          error={fieldError("secondaryPhone")}
          onChange={(event) => setSecondaryPhone(event.target.value)}
        />

        <BirthDateField
          parts={dobParts}
          onChange={setDobParts}
          iso={dateOfBirth}
          problem={dobProblem}
        />

        <Select
          label={t("intake.field.gender")}
          value={gender}
          placeholder={t("intake.field.gender")}
          options={[
            { value: "MALE", label: t("intake.gender.MALE") },
            { value: "FEMALE", label: t("intake.gender.FEMALE") },
          ]}
          onChange={(event) => setGender(event.target.value)}
        />
        <TextInput
          label={t("intake.field.nationalId")}
          numeric
          value={nationalId}
          onChange={(event) => setNationalId(event.target.value)}
        />
        <TextInput
          label={t("patients.detail.address")}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
        />

      </div>
    </Card>
    <ActionBar
      primary={<Button data-testid="save-patient" loading={saving} icon={<Save size={16} aria-hidden="true" />} onClick={() => void save()}>{t("settings.save")}</Button>}
      secondary={<Button variant="secondary" onClick={onCancel}>{t("doctors.cancel")}</Button>}
    />
    </>
  );
}

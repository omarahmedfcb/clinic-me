// The doctor's printed identity — Q28's fields, Q36's screen.
// Admin picks any doctor; a doctor sees only their own row, which is what `own` means in the matrix.

import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadDoctors, type Doctor } from "../doctors/doctors-api.ts";
import { ImageField } from "./ImageField.tsx";
import {
  loadDoctorPrintIdentity,
  loadSignature,
  loadStamp,
  removeSignature,
  removeStamp,
  saveDoctorPrintIdentity,
  uploadSignature,
  uploadStamp,
  type DoctorPrintIdentity,
} from "./settings-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

interface Props {
  authFetch: AuthFetch;
  /** The caller's own membership, so a doctor holding `own` lands on their own row. */
  membershipId: string;
  /** `full` for owner and admin, `own` for a doctor. A display decision; the API decides access. */
  scope: "full" | "own" | "none";
}

export function DoctorProfilePage({ authFetch, membershipId, scope }: Props) {
  const { t } = useLocale();
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [doctorId, setDoctorId] = useState("");
  const [identity, setIdentity] = useState<DoctorPrintIdentity | null>(null);
  const [printedName, setPrintedName] = useState("");
  const [title, setTitle] = useState("");
  const [syndicateNumber, setSyndicateNumber] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadDoctors(authFetch)
      .then((all) => {
        if (cancelled) return;
        // `own` shows one row and no picker: offering a list a doctor cannot open would be a screen
        // of refusals. The API refuses regardless — this only stops the screen inviting it.
        const mine = all.filter((doctor) => doctor.membershipId === membershipId);
        const visible = scope === "own" ? mine : all;
        setDoctors(visible);
        setDoctorId((current) => (current === "" ? (visible[0]?.id ?? "") : current));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [authFetch, membershipId, scope]);

  const refresh = useCallback(async () => {
    if (doctorId === "") return;
    const value = await loadDoctorPrintIdentity(authFetch, doctorId);
    if (value === null) return;
    setIdentity(value);
    setPrintedName(value.printedName ?? "");
    setTitle(value.title);
    setSyndicateNumber(value.syndicateNumber ?? "");
  }, [authFetch, doctorId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function save(): Promise<void> {
    if (doctorId === "") return;
    setSaving(true);
    const value = await saveDoctorPrintIdentity(authFetch, doctorId, {
      printedName: printedName.trim() === "" ? null : printedName,
      title,
      syndicateNumber: syndicateNumber.trim() === "" ? null : syndicateNumber,
    });
    setSaving(false);
    if (value === null) return;
    setIdentity(value);
    setSaved(true);
  }

  return (
    <main className="mx-auto max-w-2xl p-6" data-testid="doctor-profile">
      <h1 className="mb-4 text-lg font-semibold text-ink">{t("settings.doctor.title")}</h1>

      {scope !== "own" && doctors.length > 1 && (
        <div className="mb-4">
          <Select
            label={t("settings.doctor.pick")}
            value={doctorId}
            options={doctors.map((doctor) => ({ value: doctor.id, label: doctor.fullName }))}
            onChange={(event) => {
              setDoctorId(event.target.value);
              setSaved(false);
            }}
          />
        </div>
      )}

      <Card title={t("settings.doctor.printFields")}>
        <div className="grid gap-4">
          {/* The name as it should appear on a prescription, when that differs from the login name. */}
          <TextInput
            label={t("settings.doctor.printedName")}
            value={printedName}
            onChange={(event) => {
              setPrintedName(event.target.value);
              setSaved(false);
            }}
          />
          <TextInput
            label={t("settings.doctor.printedTitle")}
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              setSaved(false);
            }}
          />
          <TextInput
            label={t("settings.doctor.syndicateNumber")}
            numeric
            value={syndicateNumber}
            onChange={(event) => {
              setSyndicateNumber(event.target.value);
              setSaved(false);
            }}
          />

          <div className="flex items-center gap-3">
            <Button
              data-testid="save-doctor-profile"
              loading={saving}
              disabled={doctorId === ""}
              onClick={() => void save()}
            >
              {t("settings.save")}
            </Button>
            {saved && <span className="text-xs text-success">{t("settings.saved")}</span>}
          </div>
        </div>
      </Card>

      <div className="mt-4 grid gap-4">
        <Card title={t("settings.doctor.signature")}>
          <ImageField
            label={t("settings.doctor.signature")}
            testId="doctor-signature"
            present={identity?.hasSignature === true}
            load={() => loadSignature(authFetch, doctorId)}
            upload={(file) => uploadSignature(authFetch, doctorId, file)}
            remove={() => removeSignature(authFetch, doctorId)}
            onChanged={() => void refresh()}
          />
        </Card>

        <Card title={t("settings.doctor.stamp")}>
          <ImageField
            label={t("settings.doctor.stamp")}
            testId="doctor-stamp"
            present={identity?.hasStamp === true}
            load={() => loadStamp(authFetch, doctorId)}
            upload={(file) => uploadStamp(authFetch, doctorId, file)}
            remove={() => removeStamp(authFetch, doctorId)}
            onChanged={() => void refresh()}
          />
        </Card>

        <p className="text-xs text-ink-subtle">{t("settings.removeKeepsFile")}</p>
      </div>
    </main>
  );
}

// «بياناتي» — a doctor editing their own printed identity, reached from the account menu. Q38.
// The roster screen is the admin's; this is the one row its owner can reach without it.

import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadDoctors, type Doctor } from "../doctors/doctors-api.ts";
import { ImageField } from "./ImageField.tsx";
import { loadUserPhoto, removeMyPhoto, uploadMyPhoto } from "../staff/staff-api.ts";
import {
  loadSignature,
  loadStamp,
  removeSignature,
  removeStamp,
  saveDoctorPrintIdentity,
  uploadSignature,
  uploadStamp,
} from "./settings-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function MyDetailsPage({
  authFetch,
  membershipId,
}: {
  authFetch: AuthFetch;
  membershipId: string;
}) {
  const { t } = useLocale();
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [printedName, setPrintedName] = useState("");
  const [printedNameEn, setPrintedNameEn] = useState("");
  const [title, setTitle] = useState("");
  const [syndicateNumber, setSyndicateNumber] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  /**
   * Found by membership, never by asking for a doctor id.
   *
   * `doctorProfile.manage` is `own` for a doctor and the server applies that scope to the lookup, so
   * a wrong id would be a 404 rather than a leak — but a screen that has to be handed the right id
   * to be correct is one that can be handed the wrong one.
   */
  const refresh = useCallback(async () => {
    const mine = (await loadDoctors(authFetch).catch(() => [])).find(
      (row) => row.membershipId === membershipId,
    );
    if (mine === undefined) return;
    setDoctor(mine);
    setPrintedName(mine.printedName ?? "");
    setPrintedNameEn(mine.printedNameEn ?? "");
    setTitle(mine.title);
    setSyndicateNumber(mine.syndicateNumber ?? "");
  }, [authFetch, membershipId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function save(): Promise<void> {
    if (doctor === null) return;
    setSaving(true);
    const value = await saveDoctorPrintIdentity(authFetch, doctor.id, {
      printedName: printedName.trim() === "" ? null : printedName,
      printedNameEn: printedNameEn.trim() === "" ? null : printedNameEn,
      title,
      syndicateNumber: syndicateNumber.trim() === "" ? null : syndicateNumber,
    });
    setSaving(false);
    if (value !== null) {
      setSaved(true);
      void refresh();
    }
  }

  if (doctor === null) {
    // Not an error: an admin or receptionist reaching this URL has no doctor record, and saying so
    // is better than an empty form that would refuse every save.
    return (
      <main className="mx-auto max-w-2xl p-6">
        <p className="text-sm text-ink-muted">{t("settings.noDoctorRecord")}</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl p-6" data-testid="my-details">
      <h1 className="mb-4 text-lg font-semibold text-ink">{t("shell.myProfile")}</h1>

      <Card title={t("doctors.printSection")}>
        <div className="grid gap-4">
          <TextInput
            label={t("settings.doctor.printedName")}
            hint={t("doctors.field.printedNameHint")}
            value={printedName}
            onChange={(event) => {
              setPrintedName(event.target.value);
              setSaved(false);
            }}
          />
          <TextInput
            label={t("settings.doctor.printedNameEn")}
            hint={t("doctors.field.printedNameEnHint")}
            value={printedNameEn}
            onChange={(event) => {
              setPrintedNameEn(event.target.value);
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
            <Button data-testid="save-my-details" loading={saving} onClick={() => void save()}>
              {t("settings.save")}
            </Button>
            {saved && <span className="text-xs text-success">{t("settings.saved")}</span>}
          </div>
        </div>
      </Card>

      <div className="mt-4 grid gap-4">
        {/* Your own face, set by you. The route takes the membership from the token, so this needs no
            authority over anybody else's account — ruled 2026-09-13. */}
        <Card title={t("staff.photo")}>
          <ImageField
            label={t("staff.photo")}
            testId="my-photo"
            present={doctor.hasPhoto}
            load={() => loadUserPhoto(authFetch, membershipId)}
            upload={(file) => uploadMyPhoto(authFetch, file)}
            remove={() => removeMyPhoto(authFetch)}
            onChanged={() => void refresh()}
          />
        </Card>
        <Card title={t("settings.doctor.signature")}>
          <ImageField
            label={t("settings.doctor.signature")}
            testId="my-signature"
            present={doctor.hasSignature}
            load={() => loadSignature(authFetch, doctor.id)}
            upload={(file) => uploadSignature(authFetch, doctor.id, file)}
            remove={() => removeSignature(authFetch, doctor.id)}
            onChanged={() => void refresh()}
          />
        </Card>
        <Card title={t("settings.doctor.stamp")}>
          <ImageField
            label={t("settings.doctor.stamp")}
            testId="my-stamp"
            present={doctor.hasStamp}
            load={() => loadStamp(authFetch, doctor.id)}
            upload={(file) => uploadStamp(authFetch, doctor.id, file)}
            remove={() => removeStamp(authFetch, doctor.id)}
            onChanged={() => void refresh()}
          />
        </Card>
        <p className="text-xs text-ink-subtle">{t("settings.removeKeepsFile")}</p>
      </div>
    </main>
  );
}

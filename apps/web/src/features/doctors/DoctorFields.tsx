// A doctor record's fields, held by the person screen (G3) beside the user's own. Only what changed is patched, and a
// blank nullable field is sent as null, which clears it.
import { useEffect, useState } from "react";
import { TextInput } from "../../design-system/fields.tsx";
import { MoneyInput } from "../../design-system/MoneyInput.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useSession } from "../auth/session.tsx";
import { ImageField } from "../settings/ImageField.tsx";
import { loadSignature, loadStamp, removeSignature, removeStamp, uploadSignature, uploadStamp } from "../settings/settings-api.ts";
import type { Doctor, updateDoctor } from "./doctors-api.ts";
import { PROFILE_LINES_MAX, ProfileLinesFields, sameLines, toLines } from "./ProfileLinesFields.tsx";
import { SpecialtyPicker } from "./SpecialtyPicker.tsx";

export type DoctorPatch = Parameters<typeof updateDoctor>[2];
const orNull = (value: string): string | null => (value.trim() === "" ? null : value.trim());

export function useDoctorForm(doctor: Doctor | null) {
  const [title, setTitle] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [licenseNumber, setLicenseNumber] = useState("");
  const [licenseExpiry, setLicenseExpiry] = useState("");
  const [roomNumber, setRoomNumber] = useState("");
  const [printedName, setPrintedName] = useState("");
  const [printedNameEn, setPrintedNameEn] = useState("");
  const [syndicateNumber, setSyndicateNumber] = useState("");
  const [linesAr, setLinesAr] = useState("");
  const [linesEn, setLinesEn] = useState("");
  const [mayAdjustPrices, setMayAdjustPrices] = useState(false);
  const [collectsPayments, setCollectsPayments] = useState(false);
  const [capPercent, setCapPercent] = useState("");
  const [capMinor, setCapMinor] = useState<number | null>(null);

  useEffect(() => {
    if (doctor === null) return;
    setTitle(doctor.title);
    setSpecialty(doctor.specialty);
    setSpecialties(doctor.specialties ?? []);
    setLicenseNumber(doctor.licenseNumber);
    setLicenseExpiry(doctor.licenseExpiry ?? "");
    setRoomNumber(doctor.roomNumber ?? "");
    setPrintedName(doctor.printedName ?? "");
    setPrintedNameEn(doctor.printedNameEn ?? "");
    setSyndicateNumber(doctor.syndicateNumber ?? "");
    setLinesAr((doctor.profileLinesAr ?? []).join("\n"));
    setLinesEn((doctor.profileLinesEn ?? []).join("\n"));
    setMayAdjustPrices(doctor.mayAdjustPrices);
    setCollectsPayments(doctor.collectsPayments);
    setCapPercent(doctor.priceAdjustmentCapPercent === null ? "" : String(doctor.priceAdjustmentCapPercent));
    setCapMinor(doctor.priceAdjustmentCapMinor);
  }, [doctor]);

  const valid =
    title.trim().length > 0 && specialty.trim().length > 0 && licenseNumber.trim().length > 0 &&
    toLines(linesAr).length <= PROFILE_LINES_MAX && toLines(linesEn).length <= PROFILE_LINES_MAX;

  function patch(): DoctorPatch {
    const out: DoctorPatch = {};
    if (doctor === null) return out;
    if (title.trim() !== doctor.title) out.title = title.trim();
    if (specialty.trim() !== doctor.specialty) out.specialty = specialty.trim();
    if (specialties.join() !== (doctor.specialties ?? []).join()) out.specialties = specialties;
    if (licenseNumber.trim() !== doctor.licenseNumber) out.licenseNumber = licenseNumber.trim();
    if (orNull(licenseExpiry) !== doctor.licenseExpiry) out.licenseExpiry = orNull(licenseExpiry);
    if (orNull(roomNumber) !== doctor.roomNumber) out.roomNumber = orNull(roomNumber);
    if (orNull(printedName) !== doctor.printedName) out.printedName = orNull(printedName);
    if (orNull(printedNameEn) !== doctor.printedNameEn) out.printedNameEn = orNull(printedNameEn);
    if (orNull(syndicateNumber) !== doctor.syndicateNumber) out.syndicateNumber = orNull(syndicateNumber);
    if (!sameLines(toLines(linesAr), doctor.profileLinesAr ?? [])) out.profileLinesAr = toLines(linesAr);
    if (!sameLines(toLines(linesEn), doctor.profileLinesEn ?? [])) out.profileLinesEn = toLines(linesEn);
    if (mayAdjustPrices !== doctor.mayAdjustPrices) out.mayAdjustPrices = mayAdjustPrices;
    if (collectsPayments !== doctor.collectsPayments) out.collectsPayments = collectsPayments;
    const percent = capPercent.trim() === "" ? null : Number(capPercent.trim());
    if (percent !== doctor.priceAdjustmentCapPercent) out.priceAdjustmentCapPercent = percent;
    if (capMinor !== doctor.priceAdjustmentCapMinor) out.priceAdjustmentCapMinor = capMinor;
    return out;
  }

  return {
    valid, patch,
    title, setTitle, specialty, setSpecialty, specialties, setSpecialties, licenseNumber, setLicenseNumber,
    licenseExpiry, setLicenseExpiry, roomNumber, setRoomNumber, printedName, setPrintedName, printedNameEn, setPrintedNameEn,
    syndicateNumber, setSyndicateNumber, linesAr, setLinesAr, linesEn, setLinesEn, mayAdjustPrices, setMayAdjustPrices,
    collectsPayments, setCollectsPayments, capPercent, setCapPercent, capMinor, setCapMinor,
  };
}

export type DoctorForm = ReturnType<typeof useDoctorForm>;

export function DoctorFields({ doctor, form, canManage, onImagesChanged }: { doctor: Doctor; form: DoctorForm; canManage: boolean; onImagesChanged: () => void }) {
  const { t } = useLocale();
  const { me, authFetch } = useSession();
  const off = !canManage;
  return (
    <div className="flex flex-col gap-4" data-testid="doctor-fields">
      <TextInput label={t("doctors.field.title")} hint={t("doctors.field.titleHint")} required disabled={off} value={form.title} onChange={(e) => form.setTitle(e.target.value)} />
      <TextInput label={t("doctors.field.specialty")} required disabled={off} value={form.specialty} onChange={(e) => form.setSpecialty(e.target.value)} />
      <SpecialtyPicker selected={form.specialties} disabled={off} onChange={form.setSpecialties} />
      <TextInput label={t("doctors.field.license")} numeric required disabled={off} value={form.licenseNumber} onChange={(e) => form.setLicenseNumber(e.target.value)} />
      <TextInput label={t("doctors.field.licenseExpiry")} hint={t("doctors.field.licenseExpiryHint")} type="date" numeric disabled={off} value={form.licenseExpiry} onChange={(e) => form.setLicenseExpiry(e.target.value)} />
      <TextInput label={t("doctors.field.room")} hint={t("doctors.field.roomHint")} disabled={off} value={form.roomNumber} onChange={(e) => form.setRoomNumber(e.target.value)} />

      <p className="mt-2 text-xs font-semibold text-ink">{t("doctors.printSection")}</p>
      <TextInput label={t("settings.doctor.printedName")} hint={t("doctors.field.printedNameHint")} disabled={off} value={form.printedName} onChange={(e) => form.setPrintedName(e.target.value)} />
      <TextInput label={t("settings.doctor.printedNameEn")} hint={t("doctors.field.printedNameEnHint")} disabled={off} value={form.printedNameEn} onChange={(e) => form.setPrintedNameEn(e.target.value)} />
      <TextInput label={t("settings.doctor.syndicateNumber")} numeric disabled={off} value={form.syndicateNumber} onChange={(e) => form.setSyndicateNumber(e.target.value)} />
      <ProfileLinesFields ar={form.linesAr} en={form.linesEn} disabled={off} onAr={form.setLinesAr} onEn={form.setLinesEn} />

      <p className="mt-2 text-xs font-semibold text-ink">{t("doctors.moneySection")}</p>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" data-testid="doctor-may-adjust-prices" disabled={off} checked={form.mayAdjustPrices} onChange={(e) => form.setMayAdjustPrices(e.target.checked)} />
        {t("doctors.field.mayAdjustPrices")}
      </label>
      {form.mayAdjustPrices && (
        <div className="grid gap-3 ps-6 sm:grid-cols-2" data-testid="price-cap">
          <TextInput label={t("doctors.field.capPercent")} hint={t("doctors.field.capHint")} numeric inputMode="numeric" disabled={off} value={form.capPercent} data-testid="cap-percent" onChange={(e) => form.setCapPercent(e.target.value)} />
          <MoneyInput label={t("doctors.field.capAmount")} currency={me.currency} disabled={off} valueMinor={form.capMinor} onChangeMinor={form.setCapMinor} data-testid="cap-amount" />
        </div>
      )}
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" data-testid="doctor-collects-payments" disabled={off} checked={form.collectsPayments} onChange={(e) => form.setCollectsPayments(e.target.checked)} />
        {t("doctors.field.collectsPayments")}
      </label>
      {canManage && (
        <>
          <ImageField label={t("settings.doctor.signature")} testId="doctor-signature" present={doctor.hasSignature} load={() => loadSignature(authFetch, doctor.id)} upload={(file) => uploadSignature(authFetch, doctor.id, file)} remove={() => removeSignature(authFetch, doctor.id)} onChanged={onImagesChanged} />
          <ImageField label={t("settings.doctor.stamp")} testId="doctor-stamp" present={doctor.hasStamp} load={() => loadStamp(authFetch, doctor.id)} upload={(file) => uploadStamp(authFetch, doctor.id, file)} remove={() => removeStamp(authFetch, doctor.id)} onChanged={onImagesChanged} />
          <p className="text-xs text-ink-subtle">{t("settings.removeKeepsFile")}</p>
        </>
      )}
      {doctor.futureAppointmentCount > 0 && (
        <p className="numeric text-xs text-ink-muted">{t("doctors.upcoming").replace("{count}", String(doctor.futureAppointmentCount))}</p>
      )}
    </div>
  );
}

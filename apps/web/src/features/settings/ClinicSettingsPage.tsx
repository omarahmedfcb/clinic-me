// The clinic's letterhead — Q28's fields, Q36's screen. Admin and owner only.
// Until this existed the fields were reachable only with a token and curl, so every sheet printed bare.

import { useCallback, useEffect, useState } from "react";
import { FileText, Image as ImageIcon, Settings } from "lucide-react";
import { ActionBar } from "../../design-system/ActionBar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { PageHeader } from "../../design-system/PageHeader.tsx";
import { BranchesCard } from "./BranchesCard.tsx";
import { ExternalAccountsSection } from "./ExternalAccountsSection.tsx";
import { InsuranceCompaniesCard } from "./InsuranceCompaniesCard.tsx";
import { MessagingSettingsCard } from "./MessagingSettingsCard.tsx";
import { ArchiveSettingsCard } from "../archive/ArchiveSettingsCard.tsx";
import { TextInput, Textarea } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { ImageField } from "./ImageField.tsx";
import {
  loadClinicIdentity,
  loadLogo,
  removeLogo,
  saveClinicIdentity,
  uploadLogo,
  type ClinicIdentity,
} from "./settings-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

/** Q37's fields, in the order they appear on the sheet. Driven from one list so none is forgotten. */
const EXTRA_FIELDS = [
  // Q45: printed documents are English whatever the interface language is, so these two are what
  // the letterhead actually uses. First in the list because they are the first thing on the sheet.
  "nameEn",
  "addressEn",
  "tagline",
  "email",
  "whatsappPhone",
  "printedWorkingHours",
  "taxRegistrationNumber",
  "commercialRegisterNumber",
] as const;

type ExtraField = (typeof EXTRA_FIELDS)[number];

const EMPTY_EXTRA = Object.fromEntries(EXTRA_FIELDS.map((f) => [f, ""])) as Record<ExtraField, string>;

export function ClinicSettingsPage({ authFetch, onBecameMultiBranch }: { authFetch: AuthFetch; onBecameMultiBranch?: () => void }) {
  const { t } = useLocale();
  const [identity, setIdentity] = useState<ClinicIdentity | null>(null);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [secondaryPhone, setSecondaryPhone] = useState("");
  // Q37. Held as one record rather than six pieces of state: they are all optional free text and
  // they are all saved together, so six setters would be five chances to forget one.
  const [extra, setExtra] = useState<Record<ExtraField, string>>(EMPTY_EXTRA);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const refresh = useCallback(async () => {
    const value = await loadClinicIdentity(authFetch);
    if (value === null) return;
    setIdentity(value);
    setName(value.name);
    setAddress(value.address);
    setPhone(value.phone);
    setSecondaryPhone(value.secondaryPhone ?? "");
    setExtra(Object.fromEntries(EXTRA_FIELDS.map((f) => [f, value[f] ?? ""])) as Record<ExtraField, string>);
  }, [authFetch]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function save(): Promise<void> {
    setSaving(true);
    const value = await saveClinicIdentity(authFetch, {
      name,
      address,
      phone,
      // Empty clears it, and `null` is what the API reads as "clear" rather than as "leave alone".
      secondaryPhone: secondaryPhone.trim() === "" ? null : secondaryPhone,
      ...Object.fromEntries(
        EXTRA_FIELDS.map((f) => [f, extra[f].trim() === "" ? null : extra[f]]),
      ),
    });
    setSaving(false);
    if (value === null) return;
    setIdentity(value);
    setPhone(value.phone);
    setSecondaryPhone(value.secondaryPhone ?? "");
    setExtra(Object.fromEntries(EXTRA_FIELDS.map((f) => [f, value[f] ?? ""])) as Record<ExtraField, string>);
    setSaved(true);
  }

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-4" data-testid="clinic-settings">
      <PageHeader level={1} icon={Settings} title={t("settings.clinic.title")} />

      <div className="grid gap-4 min-[1200px]:grid-cols-[minmax(0,1fr)_320px]" data-testid="clinic-settings-columns">
      <Card title={t("settings.clinic.letterhead")} icon={FileText} order={0} testId="clinic-letterhead">
        <div className="grid gap-4 md:grid-cols-2">
          <TextInput
            label={t("settings.clinic.name")}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setSaved(false);
            }}
          />
          <Textarea
            label={t("settings.clinic.address")}
            rows={2}
            value={address}
            onChange={(event) => {
              setAddress(event.target.value);
              setSaved(false);
            }}
          />
          <TextInput
            label={t("settings.clinic.phone")}
            numeric
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(event) => {
              setPhone(event.target.value);
              setSaved(false);
            }}
          />
          {/* A five-digit hotline is kept as typed; a landline is parsed to E.164. The server
              decides, and the value it returns is what lands back in this box. */}
          <TextInput
            label={t("settings.clinic.secondaryPhone")}
            numeric
            type="tel"
            inputMode="tel"
            hint={t("settings.clinic.phoneHint")}
            value={secondaryPhone}
            onChange={(event) => {
              setSecondaryPhone(event.target.value);
              setSaved(false);
            }}
          />

          {EXTRA_FIELDS.map((field) => (
            <TextInput
              key={field}
              label={t(`settings.clinic.${field}` as TranslationKey)}
              numeric={field === "whatsappPhone" || field.endsWith("Number")}
              value={extra[field]}
              onChange={(event) => {
                setExtra((previous) => ({ ...previous, [field]: event.target.value }));
                setSaved(false);
              }}
            />
          ))}

        </div>
        <ActionBar
          status={saved ? { tone: "success", label: t("settings.saved"), testId: "clinic-save-state", state: "saved" } : undefined}
          primary={<Button data-testid="save-clinic" loading={saving} onClick={() => void save()}>{t("settings.save")}</Button>}
        />
      </Card>

      <div>
        <Card title={t("settings.clinic.logo")} icon={ImageIcon} order={1}>
          <ImageField
            label={t("settings.clinic.logo")}
            testId="clinic-logo"
            present={identity?.hasLogo === true}
            load={() => loadLogo(authFetch)}
            upload={(file) => uploadLogo(authFetch, file)}
            remove={() => removeLogo(authFetch)}
            onChanged={() => void refresh()}
          />
          {/* Said plainly, because "remove" usually means destroyed and here it does not. */}
          <p className="mt-2 text-xs text-ink-subtle">{t("settings.removeKeepsFile")}</p>
        </Card>
      </div>
      </div>

      {/* Phase 5 PR 1: the registry is clinic configuration, so it lives with the other settings. */}
      <div className="flex flex-col gap-4">
        <BranchesCard authFetch={authFetch} {...(onBecameMultiBranch === undefined ? {} : { onBecameMultiBranch })} />
        <InsuranceCompaniesCard authFetch={authFetch} />
        <MessagingSettingsCard authFetch={authFetch} />
        <ArchiveSettingsCard authFetch={authFetch} />
      </div>
      <ExternalAccountsSection authFetch={authFetch} />
    </main>
  );
}

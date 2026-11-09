// G1b's filters over the console's clinic list — name, status, subscription, WhatsApp, branches, specialty, city, account
// owner — shared by the list (G1c) and the send-to-clinics picker (G2), so the two can never filter differently.
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { SPECIALTY_CODES } from "../doctors/SpecialtyPicker.tsx";
import { SUBSCRIPTION_STATES, type ClinicListQuery } from "./clinic-file-api.ts";
import type { Operator } from "./platform-api.ts";

export function ClinicFilters({ query, onChange, operators, testIdPrefix = "" }: { query: ClinicListQuery; onChange: (next: ClinicListQuery) => void; operators: Operator[]; testIdPrefix?: string }) {
  const { t } = useLocale();
  const set = (key: keyof ClinicListQuery) => (event: { target: { value: string } }) => onChange({ ...query, [key]: event.target.value });
  const choices = (prefix: string, values: readonly string[]) => values.map((value) => ({ value, label: t(`${prefix}.${value}` as TranslationKey) }));
  const id = (name: string) => `${testIdPrefix}${name}`;

  return (
    <div className="grid gap-3 sm:grid-cols-4">
      <TextInput label={t("console.list.search")} value={query.q ?? ""} data-testid={id("list-search")} onChange={set("q")} />
      <Select label={t("platform.status")} value={query.status ?? ""} placeholder={t("console.list.any")} options={choices("platform.status", ["ACTIVE", "SUSPENDED", "ARCHIVED"])} data-testid={id("filter-status")} onChange={set("status")} />
      <Select label={t("console.list.subscription")} value={query.subscription ?? ""} placeholder={t("console.list.any")} options={choices("console.list.subscription", SUBSCRIPTION_STATES)} data-testid={id("filter-subscription")} onChange={set("subscription")} />
      <Select label={t("console.list.whatsapp")} value={query.whatsapp ?? ""} placeholder={t("console.list.any")} options={choices("console.list.whatsapp", ["ENABLED", "CONNECTED"])} data-testid={id("filter-whatsapp")} onChange={set("whatsapp")} />
      <Select label={t("console.list.branches")} value={query.branches ?? ""} placeholder={t("console.list.any")} options={choices("console.list.branches", ["SINGLE", "MULTI"])} data-testid={id("filter-branches")} onChange={set("branches")} />
      <Select label={t("console.list.specialty")} value={query.specialty ?? ""} placeholder={t("console.list.any")} options={choices("specialty", SPECIALTY_CODES)} data-testid={id("filter-specialty")} onChange={set("specialty")} />
      <TextInput label={t("console.list.city")} value={query.city ?? ""} data-testid={id("filter-city")} onChange={set("city")} />
      <Select label={t("console.list.accountOwner")} value={query.accountOwner ?? ""} placeholder={t("console.list.any")} options={operators.map((person) => ({ value: person.userId, label: person.fullName }))} data-testid={id("filter-owner")} onChange={set("accountOwner")} />
    </div>
  );
}

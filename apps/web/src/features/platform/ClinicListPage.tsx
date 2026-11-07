// G1c: the console's clinic list, view-only. Every filter of G1b, a name search and the count; each clinic opens its file.
// No action lives here: suspending, WhatsApp, passwords and the subscription are all on the file (ruled 2026-11-03).
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { SPECIALTY_CODES } from "../doctors/SpecialtyPicker.tsx";
import { loadClinicList, SUBSCRIPTION_STATES, type ClinicListQuery, type ClinicListRow } from "./clinic-file-api.ts";
import type { Operator } from "./platform-api.ts";

export function ClinicListPage({ operators, onOpen }: { operators: Operator[]; onOpen: (tenantId: string) => void }) {
  const { t, locale } = useLocale();
  const [query, setQuery] = useState<ClinicListQuery>({});
  const [result, setResult] = useState<{ count: number; clinics: ClinicListRow[] } | "failed" | null>(null);
  const day = new Intl.DateTimeFormat(intlLocale(locale), { year: "numeric", month: "short", day: "numeric" });

  useEffect(() => {
    let current = true;
    // A short pause so typing a name sends one request, not one per letter.
    const timer = setTimeout(() => {
      loadClinicList(query).then((loaded) => current && setResult(loaded), () => current && setResult("failed"));
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);

  const set = (key: keyof ClinicListQuery) => (event: { target: { value: string } }) => setQuery((before) => ({ ...before, [key]: event.target.value }));
  const choices = (prefix: string, values: readonly string[]) => values.map((value) => ({ value, label: t(`${prefix}.${value}` as TranslationKey) }));

  const columns: Column<ClinicListRow>[] = [
    {
      key: "name",
      header: t("platform.clinic"),
      render: (row) => (
        <Button size="sm" variant="ghost" data-testid={`open-file-${row.tenantId}`} onClick={() => onOpen(row.tenantId)}>
          {row.name}
        </Button>
      ),
    },
    { key: "status", header: t("platform.status"), render: (row) => <span className={row.status === "ACTIVE" ? "text-ink" : "text-danger"}>{t(`platform.status.${row.status}` as TranslationKey)}</span> },
    {
      key: "subscription",
      header: t("console.list.subscription"),
      render: (row) => (
        <span className="text-xs">
          <span className={row.subscription.state === "ENDED" || row.subscription.state === "ENDING" ? "block text-danger" : "block text-ink"}>
            {t(`console.list.subscription.${row.subscription.state}` as TranslationKey)}
          </span>
          {row.subscription.endsOn !== null && <span className="numeric block text-ink-subtle">{row.subscription.endsOn}</span>}
        </span>
      ),
    },
    {
      key: "size",
      header: t("platform.size"),
      render: (row) => (
        <span className="text-xs text-ink-muted">
          {t("console.file.package").replace("{n}", String(row.size.package))} · <span className="numeric">{row.size.activeDoctors}/{row.size.maxDoctors}</span> {t("platform.doctors")}
        </span>
      ),
    },
    {
      key: "lastActivity",
      header: t("platform.lastActivity"),
      render: (row) => (row.lastActivity === null ? <span className="text-ink-subtle">{t("platform.never")}</span> : <span className="numeric">{day.format(new Date(row.lastActivity))}</span>),
    },
  ];

  return (
    <div className="space-y-4" data-testid="clinic-list-page">
      <div className="grid gap-3 sm:grid-cols-4">
        <TextInput label={t("console.list.search")} value={query.q ?? ""} data-testid="list-search" onChange={set("q")} />
        <Select label={t("platform.status")} value={query.status ?? ""} placeholder={t("console.list.any")} options={choices("platform.status", ["ACTIVE", "SUSPENDED", "ARCHIVED"])} data-testid="filter-status" onChange={set("status")} />
        <Select label={t("console.list.subscription")} value={query.subscription ?? ""} placeholder={t("console.list.any")} options={choices("console.list.subscription", SUBSCRIPTION_STATES)} data-testid="filter-subscription" onChange={set("subscription")} />
        <Select label={t("console.list.whatsapp")} value={query.whatsapp ?? ""} placeholder={t("console.list.any")} options={choices("console.list.whatsapp", ["ENABLED", "CONNECTED"])} data-testid="filter-whatsapp" onChange={set("whatsapp")} />
        <Select label={t("console.list.branches")} value={query.branches ?? ""} placeholder={t("console.list.any")} options={choices("console.list.branches", ["SINGLE", "MULTI"])} data-testid="filter-branches" onChange={set("branches")} />
        <Select label={t("console.list.specialty")} value={query.specialty ?? ""} placeholder={t("console.list.any")} options={choices("specialty", SPECIALTY_CODES)} data-testid="filter-specialty" onChange={set("specialty")} />
        <TextInput label={t("console.list.city")} value={query.city ?? ""} data-testid="filter-city" onChange={set("city")} />
        <Select label={t("console.list.accountOwner")} value={query.accountOwner ?? ""} placeholder={t("console.list.any")} options={operators.map((person) => ({ value: person.userId, label: person.fullName }))} data-testid="filter-owner" onChange={set("accountOwner")} />
      </div>

      {result === "failed" ? (
        <p role="alert" className="text-sm text-danger" data-testid="list-failed">{t("platform.loadFailed")}</p>
      ) : result === null ? (
        <Spinner />
      ) : (
        <Card title={t("console.list.count").replace("{n}", String(result.count))} padded={false}>
          <div data-testid="clinic-list">
            <DataTable columns={columns} rows={result.clinics} rowKey={(row) => row.tenantId} caption={t("platform.clinics")} empty={<EmptyState title={t("platform.noClinics")} message="" />} />
          </div>
        </Card>
      )}
    </div>
  );
}

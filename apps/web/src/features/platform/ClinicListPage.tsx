// G1c: the console's clinic list, view-only. Every filter of G1b, a name search and the count; each clinic opens its file.
// No action lives here: suspending, WhatsApp, passwords and the subscription are all on the file (ruled 2026-11-03).
import { useEffect, useState } from "react";
import { Building2, Filter } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { cx } from "../../lib/cx.ts";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { dateFormatter } from "../../i18n/time.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { ClinicFilters } from "./ClinicFilters.tsx";
import { loadClinicList, type ClinicListQuery, type ClinicListRow } from "./clinic-file-api.ts";
import type { Operator } from "./platform-api.ts";

export function ClinicListPage({ operators, onOpen }: { operators: Operator[]; onOpen: (tenantId: string) => void }) {
  const { t, locale } = useLocale();
  const [query, setQuery] = useState<ClinicListQuery>({});
  const [result, setResult] = useState<{ count: number; clinics: ClinicListRow[] } | "failed" | null>(null);
  const day = dateFormatter(locale);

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

  const columns: Column<ClinicListRow>[] = [
    {
      key: "name",
      header: t("platform.clinic"),
      render: (row) => (
        <Button size="sm" variant="ghost" data-testid={`open-file-${row.tenantId}`} onClick={() => onOpen(row.tenantId)}>
          <bdi className="font-semibold">{row.name}</bdi>
        </Button>
      ),
    },
    { key: "status", header: t("platform.status"), render: (row) => (
      <span className={cx("inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        row.status === "ACTIVE" ? "border-success/20 bg-success-soft text-success" : "border-danger/30 bg-danger-soft text-danger")}>
        {t(`platform.status.${row.status}` as TranslationKey)}
      </span>
    ) },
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
      render: (row) => (row.lastActivity === null ? <span className="text-ink-subtle">{t("platform.never")}</span> : <span className="numeric">{day.format(row.lastActivity)}</span>),
    },
    {
      key: "vaccineReminders",
      header: t("console.list.vaccineReminders"),
      render: (row) => (row.vaccineRemindersWaiting > 0
        ? <span className="numeric text-warning" data-testid={`vaccine-waiting-${row.tenantId}`}>{row.vaccineRemindersWaiting}</span>
        : <span className="text-ink-subtle">—</span>),
    },
  ];

  return (
    <div className="space-y-4" data-testid="clinic-list-page">
      <Card title={t("audit.filters")} icon={Filter}>
        <ClinicFilters query={query} onChange={setQuery} operators={operators} />
      </Card>

      {result === "failed" ? (
        <Card><p role="alert" className="text-sm text-danger" data-testid="list-failed">{t("platform.loadFailed")}</p></Card>
      ) : result === null ? (
        <Spinner />
      ) : (
        <Card title={t("console.list.count").replace("{n}", String(result.count))} icon={Building2} order={0} padded={false}>
          <div data-testid="clinic-list">
            <DataTable banded columns={columns} rows={result.clinics} rowKey={(row) => row.tenantId} caption={t("platform.clinics")} empty={<EmptyState icon={Building2} title={t("platform.noClinics")} message="" />} />
          </div>
        </Card>
      )}
    </div>
  );
}

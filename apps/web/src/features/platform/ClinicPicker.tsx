// G2: choosing the clinics an operator message goes to, with G1b's filters. Only an ACTIVE clinic can be chosen, since only
// ACTIVE clinics receive messages (ruled 2026-11-08); a choice survives a filter change.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { ClinicFilters } from "./ClinicFilters.tsx";
import { loadClinicList, type ClinicListQuery, type ClinicListRow } from "./clinic-file-api.ts";
import type { Operator } from "./platform-api.ts";

export function ClinicPicker({ operators, chosen, onChange }: { operators: Operator[]; chosen: Map<string, string>; onChange: (next: Map<string, string>) => void }) {
  const { t } = useLocale();
  const [query, setQuery] = useState<ClinicListQuery>({});
  const [rows, setRows] = useState<ClinicListRow[] | "failed" | null>(null);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      loadClinicList(query).then((loaded) => current && setRows(loaded.clinics), () => current && setRows("failed"));
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);

  const toggle = (row: ClinicListRow) => {
    if (row.status !== "ACTIVE") return;
    const next = new Map(chosen);
    if (next.has(row.tenantId)) next.delete(row.tenantId);
    else next.set(row.tenantId, row.name);
    onChange(next);
  };
  const choosable = (rows === null || rows === "failed" ? [] : rows).filter((row) => row.status === "ACTIVE");

  return (
    <div className="space-y-3" data-testid="clinic-picker">
      <ClinicFilters query={query} onChange={setQuery} operators={operators} testIdPrefix="picker-" />
      <div className="flex flex-wrap items-center gap-2">
        <span className="numeric text-sm font-medium text-ink" data-testid="picker-count">{t("console.messages.chosen").replace("{n}", String(chosen.size))}</span>
        <Button size="sm" variant="ghost" disabled={choosable.length === 0} data-testid="picker-all" onClick={() => onChange(new Map([...chosen, ...choosable.map((row) => [row.tenantId, row.name] as const)]))}>
          {t("console.messages.chooseShown").replace("{n}", String(choosable.length))}
        </Button>
        <Button size="sm" variant="ghost" disabled={chosen.size === 0} data-testid="picker-clear" onClick={() => onChange(new Map())}>{t("console.messages.clearChosen")}</Button>
      </div>
      {rows === null ? (
        <Spinner />
      ) : rows === "failed" ? (
        <p role="alert" className="text-sm text-danger" data-testid="picker-failed">{t("platform.loadFailed")}</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("platform.noClinics")}</p>
      ) : (
        <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border">
          {rows.map((row) => (
            <li key={row.tenantId}>
              <label className={row.status === "ACTIVE" ? "flex cursor-pointer items-center gap-3 px-3 py-2 text-sm" : "flex items-center gap-3 px-3 py-2 text-sm text-ink-muted"}>
                <input type="checkbox" checked={row.status === "ACTIVE" && chosen.has(row.tenantId)} disabled={row.status !== "ACTIVE"} onChange={() => toggle(row)} data-testid={`pick-${row.tenantId}`} />
                <span className="text-ink">{row.name}</span>
                {row.status === "ACTIVE" ? (
                  <span className="text-xs text-ink-muted">{t("platform.status.ACTIVE")}</span>
                ) : (
                  <span className="text-xs text-danger" data-testid={`pick-why-${row.tenantId}`}>{t(`console.messages.notDelivered.${row.status}` as TranslationKey)}</span>
                )}
                <span className="text-xs text-ink-muted">{t(`console.list.subscription.${row.subscription.state}` as TranslationKey)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// «الحد اليومي لكل خدمة» (SCHEDULE-DESIGN §1.2, rows ruled 2026-11-26): a row is a working day, a service and its cap, saved on its own;
// a service with no row on a day is open. A save writes that day's caps whole, so removing a row and saving lifts its cap.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { CollapsibleSection } from "../visits/CollapsibleSection.tsx";
import { newRowId } from "./pattern.ts";
import { loadCapSettings, saveWeekdayCaps, type CapSettings } from "./schedule-settings-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
interface Row { id: string; day: string; serviceId: string; cap: string; savedDay: string | null }
const dayOf = (branchId: string, weekday: number) => `${branchId}:${weekday}`;

export function ServiceCapsSection({ authFetch, doctorId, readOnly }: { authFetch: AuthFetch; doctorId: string; readOnly: boolean }) {
  const { t, locale } = useLocale();
  const [settings, setSettings] = useState<CapSettings | null | undefined>(undefined);
  const [rows, setRows] = useState<Row[]>([]);
  const [state, setState] = useState<Record<string, "saving" | "saved" | string>>({});

  const load = useCallback(async () => {
    const loaded = await loadCapSettings(authFetch, doctorId);
    setSettings(loaded);
    setRows((loaded?.caps ?? []).map((cap) => {
      const day = dayOf(cap.branchId, cap.weekday);
      return { id: newRowId(), day, serviceId: cap.serviceId, cap: String(cap.cap), savedDay: day };
    }));
  }, [authFetch, doctorId]);
  useEffect(() => { void load(); }, [load]);

  if (settings === undefined) return null;
  if (settings === null) {
    return (
      <CollapsibleSection id="schedule-caps" title={t("caps.title")} defaultOpen>
        <p role="alert" className="text-sm text-danger" data-testid="caps-failed">{t("caps.loadFailed")}</p>
      </CollapsibleSection>
    );
  }
  const severalBranches = new Set(settings.days.map((day) => day.branchId)).size > 1;
  const dayLabel = (day: CapSettings["days"][number]) =>
    `${t(`schedules.weekday.${day.weekday}` as TranslationKey)}${severalBranches ? ` — ${day.branchName}` : ""}`;

  const saveDays = async (row: Row, next: Row[]) => {
    setState((current) => ({ ...current, [row.id]: "saving" }));
    for (const day of new Set([row.day, ...(row.savedDay === null ? [] : [row.savedDay])])) {
      const [branchId, weekday] = day.split(":") as [string, string];
      const ofDay = next.filter((other) => other.day === day && other.cap.trim() !== "");
      const caps = settings.services.map((service) => {
        const capped = ofDay.filter((other) => other.serviceId === service.id).at(-1);
        return { serviceId: service.id, cap: capped === undefined ? null : Number(capped.cap) };
      });
      const result = await saveWeekdayCaps(authFetch, doctorId, { branchId, weekday: Number(weekday), caps });
      if (!result.ok) { setState((current) => ({ ...current, [row.id]: refusalText(result.refusal, t) })); return; }
    }
    setRows((current) => current.map((other) => (other.id === row.id ? { ...other, savedDay: other.day } : other)));
    setState((current) => ({ ...current, [row.id]: "saved" }));
  };
  const set = (id: string, patch: Partial<Row>) => setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const firstDay = settings.days[0];
  const firstService = settings.services[0];

  return (
    <CollapsibleSection id="schedule-caps" title={t("caps.title")} defaultOpen={rows.length > 0}>
      <p className="text-xs text-ink-muted">{t("caps.subtitle")}</p>
      {settings.days.length === 0 ? <p className="text-sm text-ink-muted">{t("caps.noDays")}</p> : (
        <div className="grid gap-3" data-testid="caps-section">
          {rows.length === 0 && <p className="text-sm text-ink-muted">{t("caps.empty")}</p>}
          {rows.map((row) => {
            const status = state[row.id];
            return (
              <div key={row.id} className="flex flex-wrap items-end gap-3 border-b border-border pb-3 last:border-b-0" data-testid="caps-row">
                <div className="w-44">
                  <Select label={t("caps.day")} value={row.day} disabled={readOnly} data-testid="caps-row-day"
                    options={settings.days.map((day) => ({ value: dayOf(day.branchId, day.weekday), label: dayLabel(day) }))} onChange={(e) => set(row.id, { day: e.target.value })} />
                </div>
                <div className="w-48">
                  <Select label={t("caps.service")} value={row.serviceId} disabled={readOnly} data-testid="caps-row-service"
                    options={settings.services.map((service) => ({ value: service.id, label: locale === "ar" ? service.nameAr : service.nameEn }))}
                    onChange={(e) => set(row.id, { serviceId: e.target.value })} />
                </div>
                <div className="w-24">
                  <TextInput label={t("caps.cap")} type="number" min={1} inputMode="numeric" numeric value={row.cap} disabled={readOnly} data-testid="caps-row-cap"
                    onChange={(e) => set(row.id, { cap: e.target.value })} />
                </div>
                {!readOnly && (
                  <>
                    <Button size="sm" variant="secondary" loading={status === "saving"} data-testid="caps-row-save" onClick={() => void saveDays(row, rows)}>{t("caps.save")}</Button>
                    <Button size="sm" variant="ghost" data-testid="caps-row-remove" onClick={() => {
                      const next = rows.filter((other) => other.id !== row.id);
                      setRows(next);
                      if (row.savedDay !== null) void saveDays({ ...row, day: row.savedDay }, next);
                    }}>{t("schedules.weekly.remove")}</Button>
                  </>
                )}
                {status === "saved" && <span className="pb-2 text-xs text-success">{t("caps.saved")}</span>}
                {status !== undefined && status !== "saving" && status !== "saved" && <span role="alert" className="pb-2 text-xs text-danger">{status}</span>}
              </div>
            );
          })}
          {!readOnly && firstDay !== undefined && firstService !== undefined && (
            <div>
              <Button size="sm" variant="secondary" data-testid="caps-add"
                onClick={() => setRows((current) => [...current, { id: newRowId(), day: dayOf(firstDay.branchId, firstDay.weekday), serviceId: firstService.id, cap: "", savedDay: null }])}>
                {t("caps.add")}
              </Button>
            </div>
          )}
        </div>
      )}
    </CollapsibleSection>
  );
}

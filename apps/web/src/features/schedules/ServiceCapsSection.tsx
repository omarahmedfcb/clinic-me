// SCHEDULE-DESIGN §1.2: the daily cap per service, beside the working hours, for each weekday the doctor works (per branch, Q2).
// Empty means no cap; every active service is listed (Q4). Saved a weekday at a time.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { loadCapSettings, saveWeekdayCaps, type CapSettings } from "./schedule-settings-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const keyOf = (branchId: string, weekday: number, serviceId: string) => `${branchId}:${weekday}:${serviceId}`;

export function ServiceCapsSection({ authFetch, doctorId, readOnly }: { authFetch: AuthFetch; doctorId: string; readOnly: boolean }) {
  const { t, locale } = useLocale();
  const [settings, setSettings] = useState<CapSettings | null | undefined>(undefined);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [state, setState] = useState<Record<string, "saving" | "saved" | string>>({});

  const load = useCallback(async () => {
    const loaded = await loadCapSettings(authFetch, doctorId);
    setSettings(loaded);
    setDraft(Object.fromEntries((loaded?.caps ?? []).map((row) => [keyOf(row.branchId, row.weekday, row.serviceId), String(row.cap)])));
  }, [authFetch, doctorId]);
  useEffect(() => { void load(); }, [load]);

  if (settings === undefined) return null;
  if (settings === null) return <p role="alert" className="text-sm text-danger" data-testid="caps-failed">{t("caps.loadFailed")}</p>;
  const severalBranches = new Set(settings.days.map((day) => day.branchId)).size > 1;

  const save = async (branchId: string, weekday: number) => {
    const dayKey = `${branchId}:${weekday}`;
    setState((current) => ({ ...current, [dayKey]: "saving" }));
    const caps = settings.services.map((service) => {
      const typed = (draft[keyOf(branchId, weekday, service.id)] ?? "").trim();
      return { serviceId: service.id, cap: typed === "" ? null : Number(typed) };
    });
    const result = await saveWeekdayCaps(authFetch, doctorId, { branchId, weekday, caps });
    setState((current) => ({ ...current, [dayKey]: result.ok ? "saved" : refusalText(result.refusal, t) }));
    if (result.ok) await load();
  };

  return (
    <Card title={t("caps.title")} subtitle={t("caps.subtitle")}>
      {settings.days.length === 0 ? <p className="text-sm text-ink-muted">{t("caps.noDays")}</p> : (
        <div className="grid gap-5" data-testid="caps-section">
          {settings.days.map((day) => {
            const dayKey = `${day.branchId}:${day.weekday}`;
            const status = state[dayKey];
            return (
              <section key={dayKey} className="grid gap-2" data-testid={`caps-day-${day.weekday}`}>
                <h4 className="text-sm font-semibold text-ink">
                  {t(`schedules.weekday.${day.weekday}` as TranslationKey)}{severalBranches && <span className="ms-2 text-xs font-normal text-ink-muted">{day.branchName}</span>}
                </h4>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {settings.services.map((service) => {
                    const key = keyOf(day.branchId, day.weekday, service.id);
                    return (
                      <TextInput key={key} label={locale === "ar" ? service.nameAr : service.nameEn} type="number" min={1} inputMode="numeric"
                        numeric placeholder={t("caps.none")} value={draft[key] ?? ""} disabled={readOnly} data-testid={`cap-${day.weekday}-${service.id}`}
                        onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))} />
                    );
                  })}
                </div>
                {!readOnly && (
                  <div className="flex items-center gap-3">
                    <Button size="sm" variant="secondary" loading={status === "saving"} data-testid={`caps-save-${day.weekday}`} onClick={() => void save(day.branchId, day.weekday)}>
                      {t("caps.save")}
                    </Button>
                    {status === "saved" && <span className="text-xs text-success">{t("caps.saved")}</span>}
                    {status !== undefined && status !== "saving" && status !== "saved" && <span role="alert" className="text-xs text-danger">{status}</span>}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </Card>
  );
}

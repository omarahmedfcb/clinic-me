// CHARTS-DESIGN §4.6 (D2): the patient's dental treatment plan under the chart. It is workflow, not charting (ruled 2026-11-14): labels
// follow the interface language and the service its name in it; tooth numbers and surface letters stay English, left to right.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { MoneyInput } from "../../design-system/MoneyInput.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { loadServices, type Service } from "../services/services-api.ts";
import { changePlan, loadPlan, openItems, type PlanChange, type PlanItem } from "./dental-plan-api.ts";
import { SURFACES, surfaceLabel, teethOf, type Dentition, type Surface } from "./odontogram/odontogram-model.ts";
import { requestPrint } from "./print-sheet-event.ts";
import { SendSheetButton } from "../sheets/SendSheetButton.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
type Pending = { itemId: string; kind: "cancel" | "revert" | "reprice"; reason: string; priceMinor: number | null };

const statusKey = (status: string) => `dentalPlan.status.${status}` as TranslationKey;

function ToothCode({ item }: { item: Pick<PlanItem, "tooth" | "surfaces"> }) {
  const surfaces = item.surfaces.map((s) => surfaceLabel(item.tooth, s as Surface)).join("");
  return <span className="font-semibold" dir="ltr" lang="en">{surfaces === "" ? item.tooth : `${item.tooth} ${surfaces}`}</span>;
}

export function DentalPlanPanel({ authFetch, appointmentId, visitId, items, onItems, dentition, currency, disabled }: {
  authFetch: AuthFetch; appointmentId: string; visitId: string; items: PlanItem[]; onItems: (next: PlanItem[]) => void;
  dentition: Dentition; currency: string; disabled: boolean;
}) {
  const { t, locale } = useLocale();
  const [services, setServices] = useState<Service[]>([]);
  const [tooth, setTooth] = useState("");
  const [surfaces, setSurfaces] = useState<string[]>([]);
  const [serviceId, setServiceId] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const money = (minor: number) => formatMinor(minor, currency, locale);
  const nameOf = (item: { serviceNameAr: string; serviceNameEn: string }) => (locale === "ar" ? item.serviceNameAr || item.serviceNameEn : item.serviceNameEn || item.serviceNameAr);

  useEffect(() => {
    if (disabled) return;
    let cancelled = false;
    void loadServices(authFetch).then((rows) => { if (!cancelled) setServices(rows.filter((row) => row.isActive && row.type === "PROCEDURE")); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [authFetch, disabled]);

  async function apply(change: PlanChange): Promise<boolean> {
    setBusy(true);
    const result = await changePlan(authFetch, appointmentId, visitId, change);
    setBusy(false);
    if (!result.ok) { setError(refusalText(result, t)); return false; }
    setError(null);
    onItems(result.items);
    return true;
  }

  async function add(): Promise<void> {
    if (tooth === "" || serviceId === "") return;
    if (await apply({ kind: "plan", tooth, surfaces, serviceId })) { setTooth(""); setSurfaces([]); setServiceId(""); }
  }

  async function confirm(): Promise<void> {
    if (pending === null) return;
    const change: PlanChange = pending.kind === "reprice"
      ? { kind: "reprice", itemId: pending.itemId, reason: pending.reason, priceMinor: pending.priceMinor ?? 0 }
      : { kind: pending.kind, itemId: pending.itemId, reason: pending.reason };
    if (await apply(change)) setPending(null);
  }

  const shown = items.filter((item) => item.status !== "CANCELLED" || item.events.some((event) => event.eventType === "CANCELLED" && event.visitId === visitId));
  const open = openItems(items);
  const total = open.reduce((sum, item) => sum + item.priceMinor, 0);

  return (
    <div className="grid gap-3 rounded-lg border border-border p-3" dir={locale === "ar" ? "rtl" : "ltr"} lang={locale} data-testid="dental-plan">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-ink">{t("dentalPlan.title")}</p>
        {open.length > 0 && (
          <span className="text-sm text-ink" data-testid="dental-plan-total">{t("dentalPlan.openTotal").replace("{amount}", money(total))}</span>
        )}
      </div>

      {shown.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("dentalPlan.empty")}</p>
      ) : (
        <ul className="grid gap-2">
          {shown.map((item) => {
            const lastReason = [...item.events].reverse().find((event) => event.reason !== null)?.reason;
            return (
              <li key={item.id} className="grid gap-2 rounded-lg bg-surface-sunken px-3 py-2" data-testid={`plan-item-${item.id}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm text-ink"><ToothCode item={item} />{` — ${nameOf(item)}`}</span>
                  <span className="text-sm text-ink">{money(item.priceMinor)}</span>
                  <span className={`text-xs ${item.status === "PLANNED" ? "text-warning" : "text-ink-muted"}`} data-testid={`plan-status-${item.id}`}>
                    {t(statusKey(item.status))}
                  </span>
                </div>
                {item.status === "CANCELLED" && lastReason !== undefined && <p className="text-xs text-ink-muted" dir="auto">{lastReason}</p>}
                {!disabled && pending?.itemId !== item.id && (
                  <div className="flex flex-wrap gap-2">
                    {item.status === "PLANNED" && (
                      <>
                        <Button size="sm" variant="secondary" loading={busy} data-testid={`plan-done-${item.id}`} onClick={() => void apply({ kind: "done", itemId: item.id })}>{t("dentalPlan.done")}</Button>
                        <Button size="sm" variant="ghost" onClick={() => setPending({ itemId: item.id, kind: "reprice", reason: "", priceMinor: item.priceMinor })}>{t("dentalPlan.reprice")}</Button>
                        <Button size="sm" variant="ghost" data-testid={`plan-cancel-${item.id}`} onClick={() => setPending({ itemId: item.id, kind: "cancel", reason: "", priceMinor: null })}>{t("dentalPlan.cancel")}</Button>
                      </>
                    )}
                    {item.status === "DONE" && item.doneVisitId === visitId && (
                      <Button size="sm" variant="ghost" onClick={() => setPending({ itemId: item.id, kind: "revert", reason: "", priceMinor: null })}>{t("dentalPlan.undo")}</Button>
                    )}
                  </div>
                )}
                {pending?.itemId === item.id && (
                  <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
                    {pending.kind === "reprice" && (
                      <MoneyInput label={t("dentalPlan.price")} currency={currency} valueMinor={pending.priceMinor} onChangeMinor={(minor) => setPending({ ...pending, priceMinor: minor })} />
                    )}
                    <TextInput label={t("dentalPlan.reason")} value={pending.reason} data-testid="plan-reason" onChange={(e) => setPending({ ...pending, reason: e.target.value })} />
                    <Button size="sm" variant="secondary" loading={busy} disabled={pending.reason.trim() === "" || (pending.kind === "reprice" && pending.priceMinor === null)} data-testid="plan-confirm" onClick={() => void confirm()}>
                      {t(pending.kind === "reprice" ? "dentalPlan.savePrice" : pending.kind === "cancel" ? "dentalPlan.cancelItem" : "dentalPlan.undo")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setPending(null)}>{t("dentalPlan.back")}</Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!disabled && (
        <div className="grid gap-2 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
          <Select label={t("dentalPlan.tooth")} value={tooth} data-testid="plan-tooth" placeholder="—"
            options={[...teethOf(dentition)].sort((a, b) => Number(a) - Number(b)).map((value) => ({ value, label: value }))}
            onChange={(e) => { setTooth(e.target.value); setSurfaces([]); }} />
          <Select label={t("dentalPlan.procedure")} value={serviceId} data-testid="plan-service" placeholder="—"
            options={services.map((service) => ({ value: service.id, label: `${locale === "ar" ? service.nameAr : service.nameEn} — ${money(service.priceMinor)}` }))}
            onChange={(e) => setServiceId(e.target.value)} />
          <Button size="sm" variant="secondary" loading={busy} disabled={tooth === "" || serviceId === ""} data-testid="plan-add" onClick={() => void add()}>{t("dentalPlan.add")}</Button>
          {tooth !== "" && (
            <div className="flex flex-wrap items-center gap-1 sm:col-span-3">
              <span className="text-xs text-ink-muted">{t("dentalPlan.surfaces")}</span>
              {SURFACES.map((surface) => (
                <button key={surface} type="button" aria-pressed={surfaces.includes(surface)} data-testid={`plan-surface-${surface}`} dir="ltr" lang="en"
                  className={`rounded-full border px-2 py-0.5 text-xs ${surfaces.includes(surface) ? "border-primary bg-primary-soft text-ink" : "border-border text-ink-muted"}`}
                  onClick={() => setSurfaces(surfaces.includes(surface) ? surfaces.filter((s) => s !== surface) : [...surfaces, surface])}>
                  {surfaceLabel(tooth, surface)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {error !== null && <p role="alert" className="text-sm text-danger" dir="auto">{error}</p>}
      {open.length > 0 && (
        <div className="flex flex-wrap items-start gap-2">
          <Button size="sm" variant="ghost" data-testid="plan-print" onClick={() => requestPrint("treatmentPlan")}>{t("dentalPlan.print")}</Button>
          <SendSheetButton authFetch={authFetch} appointmentId={appointmentId} kind="TREATMENT_PLAN" />
        </div>
      )}
    </div>
  );
}

export function VisitPlanRows({ authFetch, appointmentId, visitId }: { authFetch: AuthFetch; appointmentId: string; visitId: string }) {
  const { t, locale } = useLocale();
  const [items, setItems] = useState<PlanItem[]>([]);
  useEffect(() => {
    let cancelled = false;
    void loadPlan(authFetch, appointmentId, visitId).then((rows) => { if (!cancelled) setItems(rows); });
    return () => { cancelled = true; };
  }, [authFetch, appointmentId, visitId]);
  const groups = [
    { title: t("dentalPlan.plannedHere"), rows: items.filter((item) => item.plannedVisitId === visitId) },
    { title: t("dentalPlan.doneHere"), rows: items.filter((item) => item.doneVisitId === visitId) },
  ].filter((group) => group.rows.length > 0);
  if (groups.length === 0) return null;
  return (
    <div className="grid gap-2" data-testid="visit-plan-rows">
      {groups.map((group) => (
        <div key={group.title}>
          <h5 className="text-xs font-semibold text-ink-muted">{group.title}</h5>
          <ul className="text-sm">
            {group.rows.map((item) => (
              <li key={item.id}>
                <ToothCode item={item} />
                {` — ${locale === "ar" ? item.serviceNameAr || item.serviceNameEn : item.serviceNameEn} · ${formatMinor(item.priceMinor, item.currency, locale)} · ${t(statusKey(item.status))}`}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

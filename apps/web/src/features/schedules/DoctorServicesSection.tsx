// Ruled 2026-11-19: the services this doctor offers, ticked on their record. All ticked is saved as "every service", so a service the
// clinic adds later is offered too. The staff drawer saves them with its own save (ruled 2026-11-20); the schedule page has this button.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { CollapsibleSection } from "../visits/CollapsibleSection.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import { loadDoctorServices, saveDoctorServices, type DoctorServices, type Outcome } from "./schedule-settings-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function useDoctorServices(authFetch: AuthFetch, doctorId: string | null) {
  const [loaded, setLoaded] = useState<DoctorServices | null | undefined>(undefined);
  const [ticked, setTicked] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (doctorId === null) { setLoaded(undefined); return; }
    const found = await loadDoctorServices(authFetch, doctorId);
    setLoaded(found);
    setTicked(new Set(found?.serviceIds ?? []));
  }, [authFetch, doctorId]);
  useEffect(() => { void load(); }, [load]);

  const services = loaded?.services ?? [];
  const all = services.length > 0 && services.every((service) => ticked.has(service.id));
  const saved = new Set(loaded?.serviceIds ?? []);
  const dirty = loaded != null && (ticked.size !== saved.size || [...ticked].some((id) => !saved.has(id)));
  const toggle = (id: string, on: boolean) =>
    setTicked((current) => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next; });
  const save = async (): Promise<Outcome<DoctorServices>> => {
    if (doctorId === null) return { ok: false, refusal: { code: "NOT_FOUND" } };
    const result = await saveDoctorServices(authFetch, doctorId, all ? [] : [...ticked]);
    if (result.ok) { setLoaded(result.value); setTicked(new Set(result.value.serviceIds)); }
    return result;
  };
  return { loaded, ticked, all, dirty, toggle, save };
}

export type DoctorServicesState = ReturnType<typeof useDoctorServices>;

export function DoctorServicesFields({ state, readOnly }: { state: DoctorServicesState; readOnly: boolean }) {
  const { t, locale } = useLocale();
  if (state.loaded === undefined) return null;
  if (state.loaded === null) return <p role="alert" className="text-sm text-danger" data-testid="doctor-services-failed">{t("doctorServices.loadFailed")}</p>;
  return (
    <div className="grid gap-3" data-testid="doctor-services">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {state.loaded.services.map((service) => (
          <label key={service.id} className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" data-testid={`doctor-service-${service.id}`} disabled={readOnly} checked={state.ticked.has(service.id)}
              onChange={(e) => state.toggle(service.id, e.target.checked)} />
            {locale === "ar" ? service.nameAr : service.nameEn}
          </label>
        ))}
      </div>
      <p className="text-xs text-ink-muted" data-testid="doctor-services-summary">{state.all ? t("doctorServices.all") : t("doctorServices.some")}</p>
      {!readOnly && state.ticked.size === 0 && <span className="text-xs text-danger" data-testid="doctor-services-none">{t("doctorServices.none")}</span>}
    </div>
  );
}

export function DoctorServicesSection({ authFetch, doctorId, readOnly, onSaved }: { authFetch: AuthFetch; doctorId: string; readOnly: boolean; onSaved?: () => void }) {
  const { t } = useLocale();
  const state = useDoctorServices(authFetch, doctorId);
  const [status, setStatus] = useState<"saving" | "saved" | string | undefined>(undefined);
  if (state.loaded === undefined) return null;

  const save = async () => {
    setStatus("saving");
    const result = await state.save();
    setStatus(result.ok ? "saved" : refusalText(result.refusal, t));
    if (result.ok) onSaved?.();
  };

  return (
    <CollapsibleSection id="schedule-services" title={t("doctorServices.title")} defaultOpen={state.loaded !== null}>
      <p className="text-xs text-ink-muted">{t("doctorServices.subtitle")}</p>
      <div className="grid gap-3">
        <DoctorServicesFields state={state} readOnly={readOnly} />
        {!readOnly && state.loaded !== null && (
          <div className="flex items-center gap-3">
            <Button size="sm" variant="secondary" loading={status === "saving"} disabled={state.ticked.size === 0} data-testid="doctor-services-save" onClick={() => void save()}>
              {t("doctorServices.save")}
            </Button>
            {status === "saved" && <span className="text-xs text-success">{t("doctorServices.saved")}</span>}
            {status !== undefined && status !== "saving" && status !== "saved" && <span role="alert" className="text-xs text-danger">{status}</span>}
          </div>
        )}
      </div>
    </CollapsibleSection>
  );
}

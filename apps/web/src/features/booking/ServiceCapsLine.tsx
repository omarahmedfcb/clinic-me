// SCHEDULE-DESIGN §3.3: before a slot is chosen, «باقي {n} من {cap}» for each capped service of the doctor's day, and a plain line when
// the chosen service is full and the booking will wait for the doctor's approval (never for the doctor's own booking, which is free).
import { useEffect, useState } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadCapsForDay, type DayCap } from "../schedules/schedule-settings-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function ServiceCapsLine({ authFetch, doctorId, date, serviceId, byOwnDoctor }: {
  authFetch: AuthFetch; doctorId: string; date: string; serviceId: string; byOwnDoctor: boolean;
}) {
  const { t, locale } = useLocale();
  const [caps, setCaps] = useState<DayCap[]>([]);

  useEffect(() => {
    let cancelled = false;
    if (doctorId === "" || date === "") { setCaps([]); return; }
    void loadCapsForDay(authFetch, doctorId, date).then((loaded) => { if (!cancelled) setCaps(loaded ?? []); });
    return () => { cancelled = true; };
  }, [authFetch, doctorId, date]);

  if (caps.length === 0) return null;
  const chosen = caps.find((cap) => cap.serviceId === serviceId);
  return (
    <div className="grid gap-1" data-testid="caps-line">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
        {caps.map((cap) => (
          <li key={`${cap.branchId}:${cap.serviceId}`} data-testid={`caps-line-${cap.serviceId}`} className={cap.serviceId === serviceId ? "font-semibold text-ink" : undefined}>
            {locale === "ar" ? cap.serviceNameAr : cap.serviceNameEn}: <span className="numeric">{t("caps.remaining").replace("{n}", String(cap.remaining)).replace("{cap}", String(cap.cap))}</span>
          </li>
        ))}
      </ul>
      {chosen !== undefined && chosen.remaining === 0 && !byOwnDoctor && (
        <p role="status" className="rounded-md border border-warning bg-warning-soft px-2 py-1 text-xs text-ink" data-testid="caps-line-pending">{t("caps.willBePending")}</p>
      )}
    </div>
  );
}

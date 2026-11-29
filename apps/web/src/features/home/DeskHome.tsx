// HOME-DESIGN §3: the desk's day: bookings per doctor, arrived and late, unpaid charges and today's failed WhatsApp messages.
// Each read is made only when the role may make it, so a refusal never reaches the page; the owner's home reuses this block.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadDay } from "../appointments/book-api.ts";
import { useSession } from "../auth/session.tsx";
import { loadPaymentsOverview } from "../billing/billing-api.ts";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { deskDay, loadFailedToday, settle, type DeskDay } from "./home-api.ts";
import { alertTone, EmptyDay, Section, Tile, Tiles } from "./HomeTiles.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
interface Loaded { day: DeskDay | null; unpaid: { count: number; minor: number } | null; failed: number | null }

export function DeskHome({ authFetch, onNavigate, now, checkIn = true }: { authFetch: AuthFetch; onNavigate: (path: string) => void; now: Date; checkIn?: boolean }) {
  const { t, locale } = useLocale();
  const { me } = useSession();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const mayReadPayments = (me.permissions["payments.read"] ?? "none") !== "none";

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [bookings, unpaid, failed] = await Promise.all([
        settle(() => loadDay(authFetch, clinicToday())),
        mayReadPayments ? settle(async () => {
          const overview = await loadPaymentsOverview(authFetch);
          if (overview === null) throw new Error("no overview");
          return { count: overview.charges.filter((charge) => charge.balanceMinor > 0).length, minor: overview.outstandingMinor };
        }) : Promise.resolve(null),
        settle(() => loadFailedToday(authFetch)),
      ]);
      if (!cancelled) setLoaded({ day: bookings === null ? null : deskDay(bookings, now), unpaid, failed });
    })();
    return () => { cancelled = true; };
  }, [authFetch, mayReadPayments, now]);

  if (loaded === null) return null;
  const { day } = loaded;
  return (
    <div className="grid gap-6" data-testid="home-desk">
      <Section title={t("home.desk.today")} testId="home-desk-today">
        {day !== null && day.total === 0 ? <EmptyDay /> : (
          <>
            <Tiles>
              <Tile label={t("home.desk.bookings")} value={day?.total ?? null} onOpen={() => onNavigate("/day")} testId="home-desk-bookings" />
              <Tile label={t("home.desk.arrived")} value={day?.arrived ?? null} onOpen={() => onNavigate("/queue")} testId="home-desk-arrived" tone="success" />
              <Tile label={t("home.desk.late")} value={day?.late ?? null} onOpen={() => onNavigate("/day")} testId="home-desk-late" tone={alertTone(day?.late ?? null, "danger")} />
            </Tiles>
            {day !== null && (
              <ul className="grid gap-1 text-sm text-ink" data-testid="home-desk-per-doctor">
                {day.perDoctor.map((row) => (
                  <li key={row.doctorName} className="flex items-baseline gap-2 border-b border-border py-row">
                    <span>{row.doctorName}</span><span className="numeric">{row.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Section>
      <Tiles>
        {mayReadPayments && (
          <Tile label={t("home.desk.unpaid")} onOpen={() => onNavigate("/payments")} testId="home-desk-unpaid" tone={alertTone(loaded.unpaid?.count ?? null, "warning")}
            value={loaded.unpaid === null ? null : <>{loaded.unpaid.count}<span className="ms-2 text-sm font-normal text-ink-muted">{formatMinor(loaded.unpaid.minor, me.currency, locale)}</span></>} />
        )}
        <Tile label={t("home.desk.failed")} value={loaded.failed} testId="home-desk-failed" tone={alertTone(loaded.failed, "danger")} />
      </Tiles>
      {checkIn && <div><Button data-testid="home-check-in" onClick={() => onNavigate("/queue")}>{t("home.desk.checkIn")}</Button></div>}
    </div>
  );
}

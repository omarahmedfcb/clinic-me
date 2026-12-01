// DESIGN-SYSTEM.md v2 §5: the desk's side cards: the doctors' day (each count opens the day view), the collection summary for
// whoever may read payments, and the earliest free time today, from the same day descriptions the booking flow cuts slots from.
import type { ReactNode } from "react";
import { CalendarClock, CalendarDays, Receipt, UserRound, Wallet } from "lucide-react";
import { Avatar } from "../../design-system/Avatar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatTime } from "../../i18n/time.ts";
import { useUserPhoto } from "../staff/use-user-photo.ts";
import type { DeskDay } from "./home-api.ts";

type DoctorPhoto = { membershipId: string; hasPhoto?: boolean };
function DoctorAvatar({ name, photo }: { name: string; photo: DoctorPhoto }) {
  return <Avatar name={name} src={useUserPhoto(photo.membershipId, photo.hasPhoto)} size="md" />;
}

export function DoctorsDayCard({ perDoctor, specialties, doctors = new Map(), onNavigate, order }: {
  perDoctor: DeskDay["perDoctor"]; specialties: ReadonlyMap<string, string>; doctors?: ReadonlyMap<string, DoctorPhoto>; onNavigate: (path: string) => void; order: number;
}) {
  const { t } = useLocale();
  return (
    <Card title={t("home.desk.doctors")} icon={UserRound} order={order} padded={false}>
      <ul className="grid text-sm text-ink" data-testid="home-desk-per-doctor">
        {perDoctor.map((row) => (
          <li key={row.doctorName} className="flex items-center gap-3 border-b border-border px-card-x py-row last:border-0">
            {doctors.get(row.doctorId) === undefined ? <Avatar name={row.doctorName} src={null} size="md" />
              : <DoctorAvatar name={row.doctorName} photo={doctors.get(row.doctorId) as DoctorPhoto} />}
            <span className="min-w-0">
              <span className="block font-semibold">{row.doctorName}</span>
              {specialties.get(row.doctorId) !== undefined && <span className="block text-xs text-ink-muted">{specialties.get(row.doctorId)}</span>}
            </span>
            <span className="inline-flex items-center gap-1 text-ink-muted"><CalendarDays size={14} aria-hidden="true" />
              <span className="numeric" aria-label={t("home.desk.doctorCount").replace("{n}", String(row.count))}>{row.count}</span>
            </span>
            <span className="ms-auto"><Button size="sm" variant="secondary" onClick={() => onNavigate("/day")}>{t("home.desk.openDay")}</Button></span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function CollectionCard({ collected, unpaid, onNavigate, order }: { collected: ReactNode | null; unpaid: ReactNode; onNavigate: (path: string) => void; order: number }) {
  const { t } = useLocale();
  return (
    <Card title={t("home.desk.collection")} icon={Wallet} order={order}>
      <div className="grid gap-3">
        <div className="flex items-center gap-3 rounded-xl bg-primary-soft px-4 py-3" data-testid="home-desk-collected">
          <span className="min-w-0 flex-1">
            <span className="numeric block font-heading text-xl font-bold text-primary" data-testid="home-desk-collected-value">{collected ?? t("home.couldNotLoad")}</span>
            <span className="block text-sm text-ink-muted">{t("home.desk.collectedToday")}</span>
          </span>
          <Receipt size={24} aria-hidden="true" className="text-primary" />
        </div>
        {unpaid}
        <Button variant="secondary" fullWidth icon={<Wallet size={18} aria-hidden="true" />} onClick={() => onNavigate("/payments")}>{t("home.desk.openPayments")}</Button>
      </div>
    </Card>
  );
}

export function NextFreeBanner({ next, mayBook, onNavigate }: { next: { doctorName: string; start: string } | null; mayBook: boolean; onNavigate: (path: string) => void }) {
  const { t, locale } = useLocale();
  return (
    <div className="motion-rise flex flex-wrap items-center gap-4 rounded-card border border-amber/30 bg-amber-soft px-5 py-4 shadow-card" data-testid="home-desk-next-free">
      <span className="flex items-center gap-2 font-heading text-base font-bold text-ink"><CalendarClock size={22} aria-hidden="true" className="text-amber-ink" />{t("home.desk.nextFree")}</span>
      {next === null ? <span className="text-sm text-ink-muted">{t("home.desk.nextFreeNone")}</span> : (
        <span className="flex items-center gap-2 text-ink">
          <span className="numeric text-lg font-bold" data-testid="home-desk-next-free-time">{formatTime(next.start, locale)}</span>
          <span className="text-ink-muted">·</span><bdi>{next.doctorName}</bdi>
        </span>
      )}
      {next !== null && mayBook && (
        <span className="ms-auto"><Button variant="secondary" size="sm" icon={<CalendarDays size={16} aria-hidden="true" />} onClick={() => onNavigate("/appointments")}>{t("home.desk.nextFreeBook")}</Button></span>
      )}
    </div>
  );
}

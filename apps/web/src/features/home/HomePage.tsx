// HOME-DESIGN (ruled 2026-11-15) and DESIGN-SYSTEM.md v2 §5: the screen at "/", a greeting by name and time of day as its title,
// the date under it, the desk's actions at its end, then the role's own day; a non-practising owner keeps the day view's timeline.
import { useMemo } from "react";
import { CalendarDays, CalendarPlus, LogIn } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { formatDate } from "../../i18n/time.ts";
import { practisingOwnerOrAdmin } from "../auth/own-doctor.ts";
import { useSession } from "../auth/session.tsx";
import { DayTimelineSection } from "../day-view/DayTimelineSection.tsx";
import { DeskHome } from "./DeskHome.tsx";
import { DoctorHome } from "./DoctorHome.tsx";
import { firstName, greetingKey } from "./home-api.ts";
import { Section } from "./HomeTiles.tsx";
import { OwnerHome } from "./OwnerHome.tsx";

const FULL_DATE: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" };

export function HomePage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t, locale } = useLocale();
  const { me, authFetch } = useSession();
  const now = useMemo(() => new Date(), []);
  const first = firstName(me.user.fullName);
  const addressed = me.holdsDoctorRecord === true ? t("home.doctorName").replace("{name}", first) : first;
  const mayReadAppointments = (me.permissions["appointments.read"] ?? "none") !== "none";
  const mayBook = (me.permissions["appointments.write"] ?? "none") !== "none";
  const practising = practisingOwnerOrAdmin(me);
  const doctorDay = me.role === "DOCTOR" || practising;
  const owner = !doctorDay && (me.role === "OWNER" || me.role === "ADMIN");
  return (
    <div className="mx-auto grid max-w-6xl gap-4" data-testid="home">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-ink" data-testid="home-greeting">
            {t(greetingKey(now) as TranslationKey).replace("{name}", addressed)}
          </h1>
          <p className="numeric text-sm text-ink-muted" data-testid="home-date">{formatDate(now, locale, FULL_DATE)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mayReadAppointments && (
            <Button variant="secondary" icon={<CalendarDays size={18} aria-hidden="true" />} data-testid="home-open-month" onClick={() => onNavigate("/appointments")}>{t("home.openMonth")}</Button>
          )}
          {!doctorDay && (
            <Button variant="secondary" icon={<LogIn size={18} aria-hidden="true" />} data-testid="home-check-in" onClick={() => onNavigate("/queue")}>{t("home.desk.checkIn")}</Button>
          )}
          {!doctorDay && mayBook && (
            <Button icon={<CalendarPlus size={18} aria-hidden="true" />} data-testid="home-book" onClick={() => onNavigate("/appointments")}>{t("home.book")}</Button>
          )}
        </div>
      </div>
      {me.role === "DOCTOR" ? <DoctorHome authFetch={authFetch} onNavigate={onNavigate} />
        : practising ? <DoctorHome authFetch={authFetch} onNavigate={onNavigate} pinOwn />
        : owner ? <OwnerHome authFetch={authFetch} onNavigate={onNavigate} now={now} />
        : <DeskHome authFetch={authFetch} onNavigate={onNavigate} now={now} full />}
      {owner && mayReadAppointments && (
        <Section title={t("home.timeline")} testId="home-timeline">
          <DayTimelineSection />
        </Section>
      )}
    </div>
  );
}

// HOME-DESIGN (ruled 2026-11-15): the screen at "/", where the app lands and «اليوم» points. A greeting by name and time of day,
// "month view", the role's own day, then the day view's own timeline (one data path, one "today") for whoever may read appointments.
import { useMemo } from "react";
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

const FULL_DATE: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" };
import { Section } from "./HomeTiles.tsx";
import { OwnerHome } from "./OwnerHome.tsx";

export function HomePage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t, locale } = useLocale();
  const { me, authFetch } = useSession();
  const now = useMemo(() => new Date(), []);
  const first = firstName(me.user.fullName);
  const addressed = me.holdsDoctorRecord === true ? t("home.doctorName").replace("{name}", first) : first;
  const mayReadAppointments = (me.permissions["appointments.read"] ?? "none") !== "none";
  const practising = practisingOwnerOrAdmin(me);
  return (
    <div className="mx-auto grid max-w-4xl gap-6" data-testid="home">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-ink" data-testid="home-greeting">
            {t(greetingKey(now) as TranslationKey).replace("{name}", addressed)}
          </h1>
          <p className="numeric text-sm text-ink-muted" data-testid="home-date">{formatDate(now, locale, FULL_DATE)}</p>
        </div>
        {mayReadAppointments && (
          <Button variant="secondary" data-testid="home-open-month" onClick={() => onNavigate("/appointments")}>{t("home.openMonth")}</Button>
        )}
      </div>
      {me.role === "DOCTOR" ? <DoctorHome authFetch={authFetch} onNavigate={onNavigate} />
        : practising ? <DoctorHome authFetch={authFetch} onNavigate={onNavigate} pinOwn />
        : me.role === "OWNER" || me.role === "ADMIN" ? <OwnerHome authFetch={authFetch} onNavigate={onNavigate} now={now} />
        : <DeskHome authFetch={authFetch} onNavigate={onNavigate} now={now} />}
      {mayReadAppointments && (
        <Section title={t("home.timeline")} testId="home-timeline">
          <DayTimelineSection pinOwn={practising} />
        </Section>
      )}
    </div>
  );
}

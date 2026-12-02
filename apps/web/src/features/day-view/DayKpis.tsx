// The four numbers above the timeline as the v2 stat strip (DESIGN-SYSTEM.md v2 §4): who is here, what today holds, what is
// slipping, what is done. Only `late` is tinted, in amber rather than red: a patient running behind is a thing to notice.
import { CheckCircle2, Clock, CalendarCheck, Users } from "lucide-react";
import { alertTone, StatCell, StatStrip, type Tone } from "../../design-system/StatTiles.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import type { DaySummary } from "./day-kpis.ts";

const CARDS: { key: keyof DaySummary; label: TranslationKey; icon: typeof Users; tone: Tone }[] = [
  { key: "waiting", label: "day.kpi.waiting", icon: Users, tone: "primary" },
  { key: "total", label: "day.kpi.total", icon: CalendarCheck, tone: "plain" },
  { key: "late", label: "day.kpi.late", icon: Clock, tone: "warning" },
  { key: "completed", label: "day.kpi.completed", icon: CheckCircle2, tone: "success" },
];

export function DayKpis({ summary }: { summary: DaySummary }) {
  const { t } = useLocale();
  return (
    <StatStrip testId="day-kpis">
      {CARDS.map(({ key, label, icon, tone }) => (
        <StatCell key={key} testId={`kpi-${key}`} label={t(label)} value={summary[key]} icon={icon}
          tone={key === "late" ? alertTone(summary.late, "warning") : tone} />
      ))}
    </StatStrip>
  );
}

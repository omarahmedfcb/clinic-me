// HOME-DESIGN: the home screen's building blocks. A number links to the screen it counts; a read that failed says so, never zero.
// The tiles themselves live in the design system (DESIGN-SYSTEM.md v2 §4); a section's title is a heading in the heading face.
import type { ReactNode } from "react";
import { CalendarCheck } from "lucide-react";
import { useLocale } from "../../i18n/locale-context.tsx";

export { alertTone, StatCell, StatStrip, Tile, Tiles, type Tone } from "../../design-system/StatTiles.tsx";

export function Section({ title, children, testId }: { title: string; children: ReactNode; testId: string }) {
  return (
    <section className="grid gap-3" data-testid={testId}>
      <h2 className="font-heading text-base font-bold text-ink">{title}</h2>
      {children}
    </section>
  );
}

export function EmptyDay() {
  const { t } = useLocale();
  return (
    <div className="flex items-center gap-3 rounded-card bg-surface-raised px-5 py-4 shadow-card">
      <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-full bg-primary-soft text-primary"><CalendarCheck size={22} strokeWidth={1.75} /></span>
      <p className="text-sm text-ink-muted" data-testid="home-empty-day">{t("home.emptyDay")}</p>
    </div>
  );
}

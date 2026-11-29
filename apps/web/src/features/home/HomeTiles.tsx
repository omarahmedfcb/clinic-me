// HOME-DESIGN: the home screen's building blocks. A number links to the screen it counts; a read that failed says so, never zero.
// A tile's tone carries its meaning through the design tokens only (founder's review of #290), so a theme restyles every tile at once.
import type { ReactNode } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";

export type Tone = "plain" | "success" | "info" | "danger" | "warning" | "primary";

const TONE: Record<Tone, { frame: string; value: string }> = {
  plain: { frame: "border-border bg-surface", value: "text-ink" },
  success: { frame: "border-success bg-success-soft", value: "text-success" },
  info: { frame: "border-info bg-info-soft", value: "text-info" },
  danger: { frame: "border-danger bg-danger-soft", value: "text-danger" },
  warning: { frame: "border-warning bg-warning-soft", value: "text-warning" },
  primary: { frame: "border-primary bg-primary-soft", value: "text-primary" },
};

export const alertTone = (count: number | null, tone: "danger" | "warning"): Tone => ((count ?? 0) > 0 ? tone : "plain");

export function Tile({ label, value, onOpen, testId, tone = "plain" }: {
  label: string; value: ReactNode | null; onOpen?: () => void; testId: string; tone?: Tone;
}) {
  const { t } = useLocale();
  const shown: Tone = value === null ? "plain" : tone;
  const body = (
    <>
      <span className={`numeric block text-xl font-semibold ${TONE[shown].value}`} data-testid={`${testId}-value`}>
        {value === null ? <span className="text-sm font-normal text-ink-muted">{t("home.couldNotLoad")}</span> : value}
      </span>
      <span className="mt-0.5 block text-sm text-ink-muted">{label}</span>
    </>
  );
  const frame = `rounded-xl border px-tile-x py-tile-y text-start ${TONE[shown].frame}`;
  return onOpen === undefined
    ? <div className={frame} data-testid={testId} data-tone={shown}>{body}</div>
    : <button type="button" className={`${frame} hover:border-primary`} data-testid={testId} data-tone={shown} onClick={onOpen}>{body}</button>;
}

export function Tiles({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{children}</div>;
}

export function Section({ title, children, testId }: { title: string; children: ReactNode; testId: string }) {
  return (
    <section className="grid gap-3" data-testid={testId}>
      <h2 className="text-sm font-semibold text-ink-muted">{title}</h2>
      {children}
    </section>
  );
}

export function EmptyDay() {
  const { t } = useLocale();
  return <p className="rounded-xl border border-dashed border-border p-4 text-sm text-ink-muted" data-testid="home-empty-day">{t("home.emptyDay")}</p>;
}

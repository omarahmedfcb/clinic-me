// DESIGN-SYSTEM.md v2 §3: a screen's title in Cairo bold with an optional icon, a muted line under it, and its actions at the end.
// The level stays the screen's own (the shell's h1 is the clinic's name on most screens), so a heading query keeps finding it.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function PageHeader({ title, subtitle, actions, icon: Icon, level = 2, testId }: {
  title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; icon?: LucideIcon; level?: 1 | 2; testId?: string;
}) {
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <header className="flex flex-wrap items-start justify-between gap-3" data-testid={testId}>
      <div className="min-w-0">
        <Heading className="flex items-center gap-2 font-heading text-2xl font-bold text-ink">
          {Icon !== undefined && <Icon size={26} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-primary" />}
          {title}
        </Heading>
        {subtitle !== undefined && <p className="mt-0.5 text-sm text-ink-muted">{subtitle}</p>}
      </div>
      {actions !== undefined && <div className="flex flex-wrap items-center gap-2 print:hidden">{actions}</div>}
    </header>
  );
}

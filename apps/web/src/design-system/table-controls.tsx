// DESIGN-SYSTEM.md v2 §4: the controls around a table: filter pills above it, which say which one is on, and pagination under
// it with a summary, numbered pages and the ends disabled. Both are controlled; the screen owns the state.
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale } from "../i18n/locale-context.tsx";
import { cx } from "../lib/cx.ts";

export function FilterPills<Value extends string>({ value, options, onChange, testId }: {
  value: Value; options: ReadonlyArray<{ value: Value; label: string }>; onChange: (value: Value) => void; testId?: string;
}) {
  return (
    <div className="flex flex-wrap gap-2" data-testid={testId}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} data-testid={testId === undefined ? undefined : `${testId}-${option.value}`}
          onClick={() => onChange(option.value)}
          className={cx("rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors",
            option.value === value ? "bg-primary text-white" : "text-ink-muted hover:bg-primary-soft hover:text-primary")}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

function pages(current: number, count: number): Array<number | "gap"> {
  const wanted = new Set([0, count - 1, current - 1, current, current + 1].filter((page) => page >= 0 && page < count));
  const sorted = [...wanted].sort((a, b) => a - b);
  return sorted.flatMap((page, index) => (index > 0 && page - sorted[index - 1]! > 1 ? ["gap" as const, page] : [page]));
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) {
  const { t } = useLocale();
  const count = Math.max(1, Math.ceil(total / pageSize));
  const shown = Math.max(0, Math.min(pageSize, total - page * pageSize));
  const step = "flex size-8 items-center justify-center rounded-lg border border-border text-sm disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <span className="text-sm text-ink-muted" data-testid="pagination-summary">
        {t("table.shown").replace("{shown}", String(shown)).replace("{total}", String(total))}
      </span>
      <nav className="flex items-center gap-1.5" aria-label={t("table.pages")}>
        <button type="button" className={step} disabled={page === 0} aria-label={t("table.previous")} data-testid="pagination-previous" onClick={() => onPage(page - 1)}>
          <ChevronRight size={16} aria-hidden="true" className="ltr:rotate-180" />
        </button>
        {pages(page, count).map((entry, index) =>
          entry === "gap" ? <span key={`gap-${index}`} className="px-1 text-ink-muted">…</span> : (
            <button key={entry} type="button" aria-current={entry === page ? "page" : undefined} onClick={() => onPage(entry)}
              className={cx(step, "numeric", entry === page && "border-primary bg-primary text-white")}>{entry + 1}</button>
          ))}
        <button type="button" className={step} disabled={page >= count - 1} aria-label={t("table.next")} data-testid="pagination-next" onClick={() => onPage(page + 1)}>
          <ChevronLeft size={16} aria-hidden="true" className="ltr:rotate-180" />
        </button>
      </nav>
    </div>
  );
}

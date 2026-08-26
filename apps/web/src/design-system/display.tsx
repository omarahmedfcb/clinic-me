import type { ReactNode } from "react";
import { cx } from "../lib/cx.ts";
import type { AppointmentStatus } from "../domain/appointment-status.ts";
import { t } from "../i18n/strings.ts";

/** Card, StatusBadge, EmptyState, DataTable — the read-only half of the design system. */

interface CardProps {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  padded?: boolean;
}

export function Card({ title, subtitle, actions, children, padded = true }: CardProps) {
  return (
    <section className="rounded-card border border-border bg-surface-raised shadow-[0_1px_2px_rgba(18,32,31,0.04)]">
      {(title !== undefined || actions !== undefined) && (
        <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="flex flex-col gap-0.5">
            {title !== undefined && <h3 className="text-sm font-semibold text-ink">{title}</h3>}
            {subtitle !== undefined && <p className="text-xs text-ink-muted">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      <div className={cx(padded && "px-5 py-4")}>{children}</div>
    </section>
  );
}

/**
 * Status colours are chosen so the eight appointment states stay distinguishable when printed in
 * greyscale as well as on screen — the schedule still gets printed in a real Egyptian clinic. Each
 * badge carries its own border rather than relying on fill alone, for the same reason.
 */
const STATUS_TONES: Record<AppointmentStatus, string> = {
  BOOKED: "bg-info-soft text-info border-info/25",
  CONFIRMED: "bg-primary-soft text-primary border-primary/25",
  ARRIVED: "bg-surface-sunken text-ink border-border-strong",
  WAITING: "bg-warning-soft text-warning border-warning/25",
  IN_CONSULTATION: "bg-info-soft text-info border-info/40",
  COMPLETED: "bg-success-soft text-success border-success/25",
  CANCELLED: "bg-surface-sunken text-ink-muted border-border-strong",
  NO_SHOW: "bg-danger-soft text-danger border-danger/25",
};

export function StatusBadge({ status }: { status: AppointmentStatus }) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        STATUS_TONES[status],
      )}
    >
      {t(`appointment.status.${status}`)}
    </span>
  );
}

interface EmptyStateProps {
  title: string;
  message: string;
  action?: ReactNode;
}

export function EmptyState({ title, message, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-surface-sunken text-ink-subtle">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M5 7h14M5 12h9M5 17h6"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <h4 className="text-sm font-semibold text-ink">{title}</h4>
      <p className="max-w-sm text-sm leading-relaxed text-ink-muted">{message}</p>
      {action}
    </div>
  );
}

export interface Column<Row> {
  key: string;
  header: string;
  /** Right-aligned in Arabic by default; pass "end" for numeric columns that should hug the far edge. */
  align?: "start" | "end";
  render: (row: Row) => ReactNode;
  /** Prevents a long Arabic name from being wrapped into three lines in a narrow column. */
  width?: string;
}

interface DataTableProps<Row> {
  columns: ReadonlyArray<Column<Row>>;
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  empty?: ReactNode;
  caption?: string;
}

/**
 * The table scrolls inside its own container rather than pushing the page sideways. In RTL a
 * horizontally overflowing table is particularly nasty: the page scrolls the *other* way from what
 * the reader expects, and the first column — the one carrying the patient name — is the one that
 * disappears.
 */
export function DataTable<Row>({ columns, rows, rowKey, empty, caption }: DataTableProps<Row>) {
  if (rows.length === 0 && empty !== undefined) return <>{empty}</>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        {caption !== undefined && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-border">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                style={column.width !== undefined ? { width: column.width } : undefined}
                className={cx(
                  "px-4 py-3 text-xs font-semibold text-ink-muted whitespace-nowrap",
                  column.align === "end" ? "text-end" : "text-start",
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="border-b border-border last:border-0 hover:bg-surface-sunken/60">
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={cx("px-4 py-3 align-middle", column.align === "end" ? "text-end" : "text-start")}
                >
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

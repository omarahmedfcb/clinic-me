// DESIGN-SYSTEM.md v2 §4: a long form's sticky bottom bar: the primary action at the end, secondary actions beside it, and
// the autosave status as a live pill at the start; it reports its height so the page can pad by it and its last card clears the bar.
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { cx } from "../lib/cx.ts";

export type SaveTone = "success" | "progress" | "danger";
const PILL: Record<SaveTone, string> = {
  success: "bg-success-soft text-success",
  progress: "bg-surface-sunken text-ink-muted",
  danger: "bg-danger-soft text-danger",
};

export function ActionBar({ primary, secondary, status, summary, notice, onHeight }: {
  primary: ReactNode; secondary?: ReactNode; summary?: ReactNode; notice?: ReactNode;
  status?: { tone: SaveTone; label: string; testId?: string; state?: string }; onHeight?: (height: number) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const report = useRef(onHeight);
  report.current = onHeight;
  useLayoutEffect(() => {
    const node = bar.current;
    if (node === null) return;
    report.current?.(node.getBoundingClientRect().height);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => report.current?.(node.getBoundingClientRect().height));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <div data-testid="action-bar" ref={bar}
      className="sticky bottom-0 z-20 mt-4 flex flex-wrap items-center gap-3 rounded-card bg-surface-raised px-4 py-3 shadow-card print:hidden">
      {status !== undefined && (
        <span role="status" data-testid={status.testId} data-state={status.state}
          className={cx("rounded-full px-3 py-1 text-xs font-semibold", PILL[status.tone])}>{status.label}</span>
      )}
      {summary}
      <span className="ms-auto flex flex-wrap items-center gap-2">
        {secondary}
        {primary}
      </span>
      {notice}
    </div>
  );
}

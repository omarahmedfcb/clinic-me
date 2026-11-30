// DESIGN-SYSTEM.md v2 §4: the one most important action on a screen, solid teal with faint arcs. The arcs are decoration
// only and hidden from assistive technology; at most one HeroCard per screen.
import type { ReactNode } from "react";
import { cx } from "../lib/cx.ts";
import { rise } from "./motion.ts";

export function HeroCard({ label, children, testId, order = 0 }: { label: string; children: ReactNode; testId?: string; order?: number }) {
  const motion = rise(order);
  return (
    <section data-testid={testId} style={motion.style}
      className={cx("relative overflow-hidden rounded-card bg-primary p-5 text-white shadow-card", motion.className)}>
      <svg aria-hidden="true" viewBox="0 0 200 120" className="pointer-events-none absolute -top-6 end-0 h-40 w-64 opacity-20" fill="none">
        <circle cx="200" cy="0" r="80" stroke="currentColor" strokeWidth="1" />
        <circle cx="200" cy="0" r="120" stroke="currentColor" strokeWidth="1" />
        <circle cx="200" cy="0" r="160" stroke="currentColor" strokeWidth="1" />
      </svg>
      <span className="relative inline-flex rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">{label}</span>
      <div className="relative mt-3">{children}</div>
    </section>
  );
}

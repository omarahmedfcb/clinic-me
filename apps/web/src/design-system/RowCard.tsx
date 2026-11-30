// DESIGN-SYSTEM.md v2 §4: a person's row: avatar initials (or a photo), the name, one line under it, and whatever the row
// offers at its end. Used by the doctor's day schedule; the name is the row's text, so the avatar stays decorative.
import type { ReactNode } from "react";
import { cx } from "../lib/cx.ts";
import { Avatar } from "./Avatar.tsx";

export function RowCard({ name, meta, trailing, testId, photo = null, accent = false, onOpen }: {
  name: string; meta?: ReactNode; trailing?: ReactNode; testId?: string; photo?: string | null; accent?: boolean; onOpen?: () => void;
}) {
  const body = (
    <>
      <Avatar name={name} src={photo} size="md" />
      <span className="min-w-0 flex-1 text-start">
        <bdi className="block truncate font-semibold text-ink">{name}</bdi>
        {meta !== undefined && <span className="block truncate text-xs text-ink-muted">{meta}</span>}
      </span>
    </>
  );
  return (
    <div data-testid={testId}
      className={cx("flex min-h-14 items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2", accent && "border-s-[3px] border-s-primary")}>
      {onOpen === undefined ? body : <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3">{body}</button>}
      {trailing !== undefined && <span className="flex shrink-0 items-center gap-2">{trailing}</span>}
    </div>
  );
}

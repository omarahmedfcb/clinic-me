// One audit event: a transaction, collapsed to who, when and how many changes. Expanded, its rows are
// listed with no numbers: they happened at one instant, and an ordinal would claim a sequence.

import { useState } from "react";
import { intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import type { TimeFormatter } from "../../i18n/time.ts";
import type { AuditEvent } from "./audit-api.ts";

const CLINIC_ROLES = new Set(["OWNER", "ADMIN", "DOCTOR", "RECEPTIONIST"]);

export function AuditEventRow({ event, stamp }: { event: AuditEvent; stamp: TimeFormatter }) {
  const { t, locale } = useLocale();
  const [open, setOpen] = useState(false);
  const count = event.entryCount;
  const more = event.entryCount - event.entries.length;
  const plural = new Intl.PluralRules(intlLocale(locale)).select(count);
  const changes = t(`audit.changes.${plural}` as TranslationKey).replace("{count}", String(count));

  return (
    <li className="border-b border-border last:border-b-0" data-testid="audit-event">
      <button
        type="button"
        className="flex min-h-13 w-full flex-wrap items-center gap-x-4 gap-y-1 px-card-x py-3 text-start hover:bg-surface-sunken/60"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="numeric text-sm font-semibold text-ink">{stamp.format(new Date(event.at))}</span>
        <span className="text-sm font-semibold text-ink">
          {event.actorName ?? "—"}
        </span>
        {CLINIC_ROLES.has(event.actorRole) && (
          <span className="text-xs text-ink-subtle" data-testid="audit-event-role">{t(`shell.role.${event.actorRole}` as TranslationKey)}</span>
        )}
        <span className="text-xs text-ink-muted" data-testid="audit-event-count">{changes}</span>
        {event.reach === null ? null : (
          <span
            className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-semibold text-primary"
            data-testid="audit-event-reach"
          >
            {t(`audit.reach.${event.reach}`)}
          </span>
        )}
      </button>

      {open ? (
        <ul className="list-none bg-surface-sunken/40 px-card-x pb-3" data-testid="audit-event-entries">
          {event.entries.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-baseline gap-x-3 py-1 text-sm" data-testid="audit-entry">
              <span className="text-ink">{t(`audit.action.${entry.action}` as TranslationKey)}</span>
              <span className="text-ink-muted">{entry.entityType}</span>
              <span className="numeric text-xs text-ink-subtle">{entry.entityId.slice(0, 8)}</span>
              {entry.security ? (
                <span className="flex flex-wrap items-baseline gap-x-3 text-xs" data-testid="audit-security">
                  <span className="rounded bg-danger-soft px-2 py-0.5 font-semibold text-danger">{t("audit.security.title")}</span>
                  <bdi className="numeric text-ink" dir="ltr" data-testid="audit-security-identifier">{entry.security.identifier}</bdi>
                  <span className="text-ink">{t(`audit.security.reason.${entry.security.reason}` as TranslationKey)}</span>
                  <bdi className="numeric text-ink-muted" dir="ltr">{entry.security.ipAddress}</bdi>
                  <bdi className="text-ink-subtle" dir="ltr">{entry.security.userAgent}</bdi>
                </span>
              ) : entry.changedFields.length === 0 ? null : (
                <span className="text-xs text-ink-muted">{entry.changedFields.join("، ")}</span>
              )}
            </li>
          ))}
          {more > 0 ? (
            <li className="pt-2 text-xs text-ink-muted" data-testid="audit-event-more">
              {t("audit.more").replace("{count}", String(more))}
            </li>
          ) : null}
        </ul>
      ) : null}
    </li>
  );
}

// «سجل التدقيق» — Phase 5 PR 11. Who did what, when, to which record. Read-only, admin and owner.
// No control on this screen writes anything: the log is append-only and this is a window onto it.

import { useCallback, useEffect, useState } from "react";
import { Filter, History, ScrollText } from "lucide-react";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { PageHeader } from "../../design-system/PageHeader.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { dateTimeFormatter } from "../../i18n/time.ts";
import { AuditEventRow } from "./AuditEventRow.tsx";
import {
  loadAuditFilters,
  loadAuditLog,
  type AuditEvent,
  type AuditFilterOptions,
  type AuditQuery,
} from "./audit-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

const PAGE_SIZE = 50;

export function AuditLogPage({ authFetch }: { authFetch: AuthFetch }) {
  const { t, locale } = useLocale();
  const [query, setQuery] = useState<AuditQuery>({});
  const [offset, setOffset] = useState(0);
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [total, setTotal] = useState(0);
  const [options, setOptions] = useState<AuditFilterOptions>({ actors: [], entityTypes: [] });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void loadAuditFilters(authFetch)
      .then(setOptions)
      .catch(() => setOptions({ actors: [], entityTypes: [] }));
  }, [authFetch]);

  const load = useCallback(async () => {
    try {
      const page = await loadAuditLog(authFetch, { ...query, limit: PAGE_SIZE, offset });
      setEvents(page.events);
      setTotal(page.total);
      setFailed(false);
    } catch {
      setEvents(null);
      setFailed(true);
    }
  }, [authFetch, query, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  // A filter change starts the list again: keeping the offset would land the reader on page three
  // of a result that now has one page, which reads as an empty log.
  const narrow = (next: Partial<AuditQuery>): void => {
    setOffset(0);
    setQuery((current) => ({ ...current, ...next }));
  };

  const stamp = dateTimeFormatter(locale, { date: { year: "numeric", month: "short", day: "numeric" } });

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4">
      <PageHeader level={1} icon={ScrollText} title={t("audit.title")} subtitle={t("audit.subtitle")} />

      <Card title={t("audit.filters")} icon={Filter} order={0}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select
            label={t("audit.filterPerson")}
            placeholder={t("audit.anyone")}
            value={query.actorUserId ?? ""}
            data-testid="audit-filter-person"
            options={options.actors.map((actor) => ({
              value: actor.userId,
              label: `${actor.fullName} · ${actor.role}`,
            }))}
            onChange={(event) => narrow({ actorUserId: event.target.value })}
          />
          <Select
            label={t("audit.filterRecord")}
            placeholder={t("audit.anyRecord")}
            value={query.entityType ?? ""}
            data-testid="audit-filter-record"
            options={options.entityTypes.map((value) => ({ value, label: value }))}
            onChange={(event) => narrow({ entityType: event.target.value })}
          />
          <TextInput
            label={t("audit.from")}
            type="date"
            numeric
            value={query.from ?? ""}
            data-testid="audit-filter-from"
            onChange={(event) => narrow({ from: event.target.value })}
          />
          <TextInput
            label={t("audit.to")}
            type="date"
            numeric
            value={query.to ?? ""}
            data-testid="audit-filter-to"
            onChange={(event) => narrow({ to: event.target.value })}
          />
        </div>
      </Card>

      <div>
        {failed ? (
          <Card>
            <p role="alert" className="text-sm text-danger" data-testid="audit-failed">
              {t("audit.loadFailed")}
            </p>
          </Card>
        ) : events === null ? (
          <Spinner />
        ) : (
          <Card
            icon={History}
            order={1}
            title={t("audit.entries")}
            subtitle={t("audit.showing")
              .replace("{shown}", String(events.length))
              .replace("{total}", String(total))}
            padded={false}
          >
            {events.length === 0 ? (
              <EmptyState icon={ScrollText} title={t("audit.empty")} message="" />
            ) : (
              <ul className="list-none" aria-label={t("audit.title")} data-testid="audit-events">
                {events.map((event) => (
                  <AuditEventRow key={`${event.actorUserId}:${event.at}`} event={event} stamp={stamp} />
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </main>
  );
}

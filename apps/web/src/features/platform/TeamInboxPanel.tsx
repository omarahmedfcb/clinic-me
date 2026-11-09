// G2c: the console's NOMED team conversations across clinics, filtered by state (new first), each opened in place with the
// team's reply, its files and closing. The clinic sees the team's replies as the team's; here the operator's name shows.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { DISPLAY_TIME_ZONE } from "../../lib/clinic-time-zone.ts";
import { TeamThreadView, type ThreadApi } from "../operator-messages/TeamThreadView.tsx";
import { refusalText } from "./refusal-text.ts";
import { attachAsTeam, closeTeamThread, loadTeamFiles, loadTeamInbox, loadTeamMessages, replyAsTeam, teamFileBlob, type InboxState, type TeamInboxThread } from "./team-inbox-api.ts";

const FILTERS: (InboxState | "ALL")[] = ["NEW", "ANSWERED", "CLOSED", "ALL"];

export function TeamInboxPanel({ onOpenClinic, onChanged }: { onOpenClinic: (tenantId: string) => void; onChanged?: () => void }) {
  const { t, locale } = useLocale();
  const [filter, setFilter] = useState<InboxState | "ALL">("NEW");
  const [threads, setThreads] = useState<TeamInboxThread[] | "failed" | null>(null);
  const [open, setOpen] = useState<TeamInboxThread | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setThreads(await loadTeamInbox(filter === "ALL" ? undefined : filter));
    } catch {
      setThreads("failed");
    }
  }, [filter]);
  useEffect(() => void refresh(), [refresh]);

  const threadApi = useMemo<ThreadApi | null>(() => {
    if (open === null) return null;
    return {
      messages: () => loadTeamMessages(open.id),
      files: () => loadTeamFiles(open.id),
      download: (file) => teamFileBlob(open.id, file.id),
      send: (body) => replyAsTeam(open.id, body),
      attach: (messageId, file) => attachAsTeam(open.id, messageId, file),
    };
  }, [open]);

  const when = new Intl.DateTimeFormat(intlLocale(locale), { timeZone: DISPLAY_TIME_ZONE, dateStyle: "medium", timeStyle: "short", hour12: false });

  async function close(thread: TeamInboxThread): Promise<void> {
    setProblem(null);
    const result = await closeTeamThread(thread.id);
    if (!result.ok) {
      setProblem(refusalText(t, result.code, result.params));
      return;
    }
    setOpen(null);
    await refresh();
    onChanged?.();
  }

  if (open !== null && threadApi !== null) {
    return (
      <Card title={open.clinicName}>
        <TeamThreadView
          api={threadApi}
          viewer="TEAM"
          onChanged={() => {
            void refresh();
            onChanged?.();
          }}
          header={
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => setOpen(null)} data-testid="team-inbox-back">{t("console.team.back")}</Button>
              <Button size="sm" variant="ghost" onClick={() => onOpenClinic(open.tenantId)}>{t("console.team.openFile")}</Button>
              {open.state !== "CLOSED" && <Button size="sm" variant="secondary" onClick={() => void close(open)} data-testid="team-inbox-close">{t("console.team.close")}</Button>}
              {problem !== null && <p role="alert" className="text-sm text-danger">{problem}</p>}
            </div>
          }
        />
      </Card>
    );
  }

  return (
    <Card title={t("console.team.title")} subtitle={t("console.team.subtitle")}>
      <div className="mb-3 flex flex-wrap gap-2">
        {FILTERS.map((name) => (
          <Button key={name} size="sm" variant={filter === name ? "primary" : "ghost"} onClick={() => setFilter(name)} data-testid={`team-filter-${name}`}>
            {t(`console.team.filter.${name}` as TranslationKey)}
          </Button>
        ))}
      </div>
      {threads === null ? null : threads === "failed" ? (
        <p role="alert" className="text-sm text-danger" data-testid="team-inbox-failed">{t("console.team.loadFailed")}</p>
      ) : threads.length === 0 ? (
        <p className="text-sm text-ink-muted" data-testid="team-inbox-empty">{t("console.team.none")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {threads.map((thread) => (
            <li key={thread.id}>
              <button type="button" className="w-full py-3 text-start" onClick={() => { setProblem(null); setOpen(thread); }} data-testid={`team-inbox-${thread.id}`}>
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium text-ink">{thread.clinicName}</span>
                  <span className="text-xs text-ink-muted" data-testid={`team-inbox-state-${thread.id}`}>{t(`console.team.state.${thread.state}` as TranslationKey)}</span>
                  <span className="numeric text-xs text-ink-muted">{t("console.team.messages").replace("{n}", String(thread.messages))}</span>
                  {thread.lastMessageAt !== null && <span className="numeric text-xs text-ink-muted">{when.format(new Date(thread.lastMessageAt))}</span>}
                  {thread.answeredByName !== null && <span className="text-xs text-ink-muted">{t("console.team.answeredBy").replace("{name}", thread.answeredByName)}</span>}
                </p>
                <p className="mt-1 line-clamp-2 text-sm text-ink" dir="auto">{thread.lastBody ?? ""}</p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

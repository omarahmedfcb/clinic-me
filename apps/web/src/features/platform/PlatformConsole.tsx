// «لوحة المشغّل» — organised around the clinic's file since G1 (ruled 2026-11-03): a view-only list, each clinic's file as its
// own page holding every action, and the cross-clinic queues as an inbox. No clinical data reaches it; the server guarantees that.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { BranchLimitsPanel } from "./BranchLimitsPanel.tsx";
import { ClinicFilePage } from "./ClinicFilePage.tsx";
import { ClinicListPage } from "./ClinicListPage.tsx";
import { DoctorLimitQueue } from "./DoctorLimitQueue.tsx";
import { SpecialtyFieldsPanel } from "./SpecialtyFieldsPanel.tsx";
import { NewClinicForm, BLANK_CLINIC } from "./NewClinicForm.tsx";
import { OperatorLogin } from "./OperatorLogin.tsx";
import { OperatorMessagesPanel } from "./OperatorMessagesPanel.tsx";
import { OperatorsPanel } from "./OperatorsPanel.tsx";
import { RecoveryCodesBanner } from "./RecoveryCodesBanner.tsx";
import { ReplaceAuthenticator } from "./ReplaceAuthenticator.tsx";
import { SubscriptionPassPanel } from "./SubscriptionPassPanel.tsx";
import { TeamInboxPanel } from "./TeamInboxPanel.tsx";
import { loadTeamInbox } from "./team-inbox-api.ts";
import { createClinic, loadMe, loadOperators, loadPassReports, onSessionEnded, type Me, type NewClinicInput, type Operator } from "./platform-api.ts";
import { refusalText } from "./refusal-text.ts";

/** A password shown once. Held in state only until the operator dismisses it. */
interface Issued {
  what: "clinic" | "reset" | "operator";
  who: string;
  password: string;
}

type Tab = "clinics" | "inbox" | "messages" | "specialtyFields" | "operators";
const TABS: Tab[] = ["clinics", "inbox", "messages", "specialtyFields", "operators"];
const TAB_LABEL: Record<Tab, TranslationKey> = { clinics: "platform.clinics", inbox: "console.inbox.title", messages: "platform.messagesTab", specialtyFields: "console.specialtyFields.title", operators: "platform.operators" };

/** The file is its own page: `/platform/clinics/<id>`, so a link or the browser's back button reaches it. */
const FILE_PATH = /^\/platform\/clinics\/([0-9a-f-]{36})\/?$/i;
const fileFromPath = (): string | null => FILE_PATH.exec(window.location.pathname)?.[1] ?? null;

export function PlatformConsole() {
  const { t } = useLocale();
  const [me, setMe] = useState<Me | null>(null);
  /** Postponed until the next sign-in. Deliberately not persisted — a reload asks again. */
  const [replacePostponed, setReplacePostponed] = useState(false);
  const [tab, setTab] = useState<Tab>("clinics");
  const [file, setFile] = useState<string | null>(fileFromPath);
  const [operators, setOperators] = useState<Operator[]>([]);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<NewClinicInput>(BLANK_CLINIC);
  const [busy, setBusy] = useState(false);
  const [listKey, setListKey] = useState(0);
  /** Ruled 2026-11-04: an unconfirmed pass report is visible on every page, as a badge and a bar, until confirmed. */
  const [waitingReports, setWaitingReports] = useState(0);
  const [waitingThreads, setWaitingThreads] = useState(0);

  const countReports = useCallback(async () => {
    setWaitingReports(((await loadPassReports()) ?? []).filter((report) => report.confirmedAt === null).length);
  }, []);
  const countThreads = useCallback(async () => {
    setWaitingThreads(await loadTeamInbox("NEW").then((threads) => threads.length, () => 0));
  }, []);

  useEffect(() => {
    if (me !== null) {
      void countReports();
      void countThreads();
    }
  }, [me, countReports, countThreads]);
  const waiting = waitingReports + waitingThreads;

  const refresh = useCallback(async () => {
    setOperators(await loadOperators().catch(() => [] as Operator[]));
  }, []);

  useEffect(() => {
    if (me !== null) void refresh();
  }, [me, refresh]);

  const [sessionEnded, setSessionEnded] = useState(false);
  useEffect(() => onSessionEnded(() => {
    setMe(null);
    setSessionEnded(true);
  }), []);

  useEffect(() => {
    const follow = () => setFile(fileFromPath());
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, []);

  const openFile = (tenantId: string | null) => {
    window.history.pushState(null, "", tenantId === null ? "/platform" : `/platform/clinics/${tenantId}`);
    setFile(tenantId);
  };

  if (me === null) {
    return (
      <OperatorLogin
        sessionEnded={sessionEnded}
        onSignedIn={(fullName) => {
          setSessionEnded(false);
          // `/platform/me` says which seat they hold, read from the server rather than trusted from the login response.
          void (async () => setMe((await loadMe()) ?? { userId: "", fullName, platformRole: "SUPPORT", recoveryCodesRemaining: 0, via: null }))();
        }}
      />
    );
  }

  // A recovery code opened this session, so the authenticator is gone: replaced or postponed until the next sign-in.
  if (me.via === "recovery" && !replacePostponed) {
    return (
      <ReplaceAuthenticator
        onPostpone={() => setReplacePostponed(true)}
        onReplaced={() => {
          void (async () => {
            setMe((await loadMe()) ?? me);
            setReplacePostponed(false);
          })();
        }}
      />
    );
  }

  return (
    <main className="mx-auto max-w-6xl p-6" data-testid="platform-console">
      {waiting > 0 && (
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning bg-warning-soft px-3 py-2 text-sm text-ink" data-testid="pass-waiting-bar">
          <span className="flex flex-col gap-1">
            {waitingReports > 0 && <span data-testid="bar-pass-reports">{t("console.inbox.passWaiting").replace("{n}", String(waitingReports))}</span>}
            {waitingThreads > 0 && <span data-testid="bar-new-threads">{t("console.inbox.threadsWaiting").replace("{n}", String(waitingThreads))}</span>}
          </span>
          <Button size="sm" variant="secondary" data-testid="pass-waiting-open" onClick={() => { setTab("inbox"); if (file !== null) openFile(null); }}>
            {t("console.inbox.open")}
          </Button>
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-ink">{t("platform.title")}</h1>
          <p className="text-sm text-ink-muted">{t("platform.subtitle")}</p>
        </div>
        <p className="text-sm text-ink-muted">
          {me.fullName} · {t(`platform.role.${me.platformRole}` as TranslationKey)}
        </p>
      </div>

      <div className="mb-4 flex gap-2">
        {TABS.map((name) => (
          <Button key={name} size="sm" variant={tab === name && file === null ? "primary" : "ghost"} data-testid={`tab-${name}`} onClick={() => { setTab(name); if (file !== null) openFile(null); }}>
            {t(TAB_LABEL[name])}
            {name === "inbox" && waiting > 0 && (
              <span className="numeric ms-2 rounded-full bg-warning-soft px-2 py-0.5 text-xs text-warning" data-testid="inbox-badge">{waiting}</span>
            )}
          </Button>
        ))}
      </div>

      {refusal !== null && <p role="alert" className="mb-3 text-sm text-danger" data-testid="platform-refusal">{refusal}</p>}

      {issued !== null && (
        <div className="mb-4">
          <Card title={t(`platform.issued.${issued.what}` as TranslationKey)}>
            <p className="text-sm text-ink">{issued.who}</p>
            <p className="numeric mt-2 select-all rounded-lg bg-surface-sunken px-3 py-2 text-lg" data-testid="issued-password">{issued.password}</p>
            {/* Shown once and never readable again — the server keeps only the hash. */}
            <p className="mt-2 text-xs text-ink-muted">{t("platform.shownOnce")}</p>
            <div className="mt-3">
              <Button size="sm" variant="secondary" data-testid="dismiss-password" onClick={() => setIssued(null)}>{t("platform.dismiss")}</Button>
            </div>
          </Card>
        </div>
      )}

      {/* On every page: a standing state of the account, not a task on one screen. */}
      <RecoveryCodesBanner remaining={me.recoveryCodesRemaining} onRegenerated={() => void (async () => setMe((await loadMe()) ?? me))()} />

      {file !== null ? (
        <ClinicFilePage tenantId={file} operators={operators} onBack={() => openFile(null)} onIssued={(who, password) => setIssued({ what: "reset", who, password })} />
      ) : tab === "inbox" ? (
        <div className="space-y-4" data-testid="operator-inbox">
          <TeamInboxPanel onOpenClinic={openFile} onChanged={() => void countThreads()} />
          <SubscriptionPassPanel onConfirmed={() => void countReports()} />
          <DoctorLimitQueue onOpen={openFile} />
          <BranchLimitsPanel onOpen={openFile} />
        </div>
      ) : tab === "messages" ? (
        <OperatorMessagesPanel operators={operators} />
      ) : tab === "specialtyFields" ? (
        <SpecialtyFieldsPanel />
      ) : tab === "operators" ? (
        <OperatorsPanel me={me} onIssued={(who, password) => setIssued({ what: "operator", who, password })} onChanged={() => void refresh()} />
      ) : (
        <>
          <div className="mb-4">
            {creating ? (
              <NewClinicForm
                draft={draft}
                busy={busy}
                onChange={setDraft}
                onCancel={() => {
                  setCreating(false);
                  setDraft(BLANK_CLINIC);
                }}
                onSubmit={async () => {
                  setBusy(true);
                  setRefusal(null);
                  const result = await createClinic({ ...draft, nameEn: (draft.nameEn ?? "").trim() === "" ? undefined : draft.nameEn?.trim() });
                  setBusy(false);
                  if (!result.ok) {
                    setRefusal(refusalText(t, result.code, result.params));
                    return;
                  }
                  setIssued({ what: "clinic", who: draft.adminFullName, password: result.temporaryPassword });
                  setCreating(false);
                  setDraft(BLANK_CLINIC);
                  setListKey((key) => key + 1);
                  await refresh();
                }}
              />
            ) : (
              <Button data-testid="new-clinic" onClick={() => setCreating(true)}>{t("platform.newClinic")}</Button>
            )}
          </div>
          <ClinicListPage key={listKey} operators={operators} onOpen={openFile} />
        </>
      )}
    </main>
  );
}

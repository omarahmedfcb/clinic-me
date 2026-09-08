// The visit screen: one screen, free text, autosave under compare-and-set. Q1, Q3, Q4, Q5, Q7, Q17.
// No completion button — finishing a visit is Q6 and arrives with PR 4.

import { useCallback, useEffect, useRef, useState } from "react";
import { Textarea } from "../../design-system/fields.tsx";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import {
  DRAFT_FIELDS,
  openDraft,
  saveDraft,
  type DraftField,
  type VisitDraft,
} from "./draft-api.ts";
import { forget, recall, recoverable, remember, type DraftText } from "./draft-store.ts";
import { VitalsSection } from "./VitalsSection.tsx";
import { ClinicalProfileSection } from "./ClinicalProfileSection.tsx";
import type { Vitals } from "../../domain/vitals.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

/** Q5 states the guarantee modestly on purpose: everything older than about two seconds. */
export const AUTOSAVE_DELAY_MS = 2000;

export type SaveState =
  | { kind: "idle" }
  | { kind: "unsaved" }
  | { kind: "saving" }
  | { kind: "saved"; at: Date }
  | { kind: "failed" }
  | { kind: "stale" };

/** The indicator's words. Never says "saved" unless the server confirmed this text. */
export function saveStateKey(state: SaveState): TranslationKey {
  switch (state.kind) {
    case "idle":
      return "draft.status.idle";
    case "unsaved":
      return "draft.status.unsaved";
    case "saving":
      return "draft.status.saving";
    case "saved":
      return "draft.status.saved";
    case "failed":
      return "draft.status.failed";
    case "stale":
      return "draft.status.stale";
  }
}

interface Props {
  authFetch: AuthFetch;
  appointmentId: string;
  /** Injected so a test can drive the clock and the delay without waiting two seconds. */
  delayMs?: number;
}

export function VisitDraftScreen({ authFetch, appointmentId, delayMs = AUTOSAVE_DELAY_MS }: Props) {
  const { t } = useLocale();
  const [draft, setDraft] = useState<VisitDraft | null>(null);
  const [openError, setOpenError] = useState<TranslationKey | null>(null);
  const [text, setText] = useState<DraftText>({});
  const [state, setState] = useState<SaveState>({ kind: "idle" });
  const [recovered, setRecovered] = useState(false);
  const [vitals, setVitals] = useState<Vitals>({});

  const revision = useRef(0);
  /** Text fields plus, since PR 7b, the whole vitals object — sent as one patch. */
  const pending = useRef<DraftText & { vitals?: Vitals }>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await openDraft(authFetch, appointmentId);
      if (cancelled) return;
      if (!result.ok) {
        setOpenError(
          result.reason === "NOT_PRESENT"
            ? "draft.notPresent"
            : result.reason === "NOT_A_DOCTOR"
              ? "draft.notADoctor"
              : "draft.openFailed",
        );
        return;
      }
      const server: DraftText = {};
      for (const field of DRAFT_FIELDS) server[field] = result.draft[field] ?? "";
      const restored = recoverable(recall(result.draft.id), result.draft.revision, server);
      revision.current = result.draft.revision;
      setDraft(result.draft);
      setText(restored.text);
      setVitals((result.draft.vitals ?? {}) as Vitals);
      setRecovered(restored.recovered);
      if (restored.recovered) setState({ kind: "unsaved" });
    })();
    return () => {
      cancelled = true;
    };
  }, [authFetch, appointmentId]);

  const flush = useCallback(async () => {
    const current = draft;
    if (current === null) return;
    const patch = pending.current;
    if (Object.keys(patch).length === 0) return;
    pending.current = {};
    setState({ kind: "saving" });

    const result = await saveDraft(authFetch, appointmentId, current.id, revision.current, patch);
    if (result.ok) {
      revision.current = result.draft.revision;
      // Only now is the local copy redundant. Clearing it earlier would lose text on a failed save.
      forget(current.id);
      setState({ kind: "saved", at: new Date() });
      return;
    }
    // Put the text back so a later save still carries it, and never claim it was saved.
    pending.current = { ...patch, ...pending.current };
    setState(result.reason === "STALE" ? { kind: "stale" } : { kind: "failed" });
  }, [authFetch, appointmentId, draft]);

  const edit = (field: DraftField, value: string) => {
    setText((previous) => {
      const next = { ...previous, [field]: value };
      if (draft !== null) remember(draft.id, revision.current, next, new Date());
      return next;
    });
    pending.current = { ...pending.current, [field]: value };
    setState((previous) => (previous.kind === "stale" ? previous : { kind: "unsaved" }));

    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), delayMs);
  };

  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);

  if (openError !== null) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {t(openError)}
        </p>
      </main>
    );
  }

  if (draft === null) {
    return <main className="mx-auto max-w-3xl p-6 text-sm text-ink-muted">{t("draft.opening")}</main>;
  }

  const savedAt = state.kind === "saved" ? state.at.toLocaleTimeString() : "";

  return (
    <main className="mx-auto max-w-3xl p-6">
      <header className="mb-4 flex items-baseline justify-between gap-3">
        <h1 className="text-lg font-semibold text-ink">{t("draft.title")}</h1>
        <p
          // aria-live so a screen reader hears the state change without hunting for it. Not
          // assertive: a save indicator must not interrupt dictation of clinical text.
          aria-live="polite"
          data-testid="save-state"
          data-state={state.kind}
          className={
            state.kind === "failed" || state.kind === "stale"
              ? "text-sm text-danger"
              : "text-sm text-ink-muted"
          }
        >
          {t(saveStateKey(state)).replace("{at}", savedAt)}
        </p>
      </header>

      {draft.resumed && !recovered && (
        <p className="mb-3 rounded-lg bg-surface-sunken px-3 py-2 text-xs text-ink-muted">
          {t("draft.resumed").replace("{at}", new Date(draft.updatedAt).toLocaleString())}
        </p>
      )}
      {recovered && (
        <p className="mb-3 rounded-lg bg-warning-soft px-3 py-2 text-xs text-ink" data-testid="recovered">
          {t("draft.recovered")}
        </p>
      )}

      <div className="mb-4 grid gap-4">
        <VitalsSection
          vitals={vitals}
          previous={(draft.previousVitals ?? {}) as Vitals}
          patientDateOfBirth={draft.patientDateOfBirth ?? null}
          onChange={(next) => {
            setVitals(next);
            pending.current = { ...pending.current, vitals: next };
            setState((previous) => (previous.kind === "stale" ? previous : { kind: "unsaved" }));
            if (timer.current !== null) clearTimeout(timer.current);
            timer.current = setTimeout(() => void flush(), delayMs);
          }}
        />
        <ClinicalProfileSection authFetch={authFetch} appointmentId={appointmentId} />
      </div>

      <form className="grid gap-4" onSubmit={(event) => event.preventDefault()}>
        {DRAFT_FIELDS.map((field) => (
          <Textarea
            key={field}
            label={t(`draft.field.${field}` as TranslationKey)}
            value={text[field] ?? ""}
            rows={field === "doctorNotes" || field === "treatmentPlan" ? 5 : 3}
            onChange={(event) => edit(field, event.target.value)}
          />
        ))}
      </form>

      {(state.kind === "failed" || state.kind === "stale") && (
        <div className="mt-4">
          <Button type="button" onClick={() => void flush()}>
            {t("draft.retry")}
          </Button>
        </div>
      )}
    </main>
  );
}

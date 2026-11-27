// Ruled 2026-11-26: a completed visit's addenda under it, each with its author and time; one more is written here and saved, append-only,
// never editing the visit's own text. Offered only to a writer on a completed visit; anyone who may read the visit sees the list.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Textarea } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatDate, NUMERIC_DATE } from "../../i18n/time.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
interface Addendum { id: string; body: string; authorName: string; createdAt: string }

export function VisitAddenda({ authFetch, appointmentId, visitId, canAdd }: { authFetch: AuthFetch; appointmentId: string; visitId: string; canAdd: boolean }) {
  const { t, locale } = useLocale();
  const [rows, setRows] = useState<Addendum[] | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const response = await authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/addenda`);
    setRows(response.ok ? ((await response.json()) as Addendum[]) : []);
  }, [authFetch, appointmentId, visitId]);
  useEffect(() => { void load(); }, [load]);

  async function save(): Promise<void> {
    if (draft.trim() === "") return;
    setBusy(true);
    const response = await authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/addenda`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: draft.trim() }),
    });
    setBusy(false);
    setFailed(!response.ok);
    if (!response.ok) return;
    setRows((await response.json()) as Addendum[]);
    setDraft("");
  }

  if (rows === null) return null;
  return (
    <section className="flex flex-col gap-2 border-t border-border pt-3" data-testid="visit-addenda">
      <h5 className="text-xs font-semibold text-ink-muted">{t("addenda.title")}</h5>
      {rows.length === 0 ? <p className="text-sm text-ink-subtle">{t("addenda.none")}</p> : (
        <ul className="flex flex-col gap-2">
          {rows.map((row) => (
            <li key={row.id} className="rounded border border-border p-2" data-testid={`addendum-${row.id}`}>
              <p className="whitespace-pre-wrap text-sm text-ink" dir="auto">{row.body}</p>
              <p className="mt-1 text-xs text-ink-subtle">{row.authorName} — <span className="numeric">{formatDate(row.createdAt, locale, NUMERIC_DATE)}</span></p>
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <div className="flex flex-col gap-2">
          <Textarea label={t("addenda.add")} hint={t("addenda.hint")} rows={3} maxLength={5000} value={draft} onChange={(e) => setDraft(e.target.value)} data-testid="addendum-body" />
          <div className="flex items-center gap-2">
            <Button size="sm" loading={busy} disabled={draft.trim() === ""} onClick={() => void save()} data-testid="addendum-save">{t("addenda.save")}</Button>
            {failed && <span role="alert" className="text-xs text-danger">{t("addenda.failed")}</span>}
          </div>
        </div>
      )}
    </section>
  );
}

// G1c: where adding a doctor is refused for the clinic's doctor limit, the admin asks the provider for more, from the same
// dialog. One request may be pending (G1a); the operator approves or refuses it in the console's inbox.
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { TextInput, Textarea } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useSession } from "../auth/session.tsx";

export function DoctorLimitRequest({ limit }: { limit: number }) {
  const { t } = useLocale();
  const { authFetch } = useSession();
  const [wanted, setWanted] = useState(String(limit + 1));
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "sent" | "pending" | "failed">("idle");
  const requested = Number.parseInt(wanted, 10);

  async function send(): Promise<void> {
    setState("busy");
    const response = await authFetch("/api/doctor-limit-requests", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(note.trim() === "" ? { requestedLimit: requested } : { requestedLimit: requested, note }),
    });
    if (response.ok) return setState("sent");
    const body = (await response.json().catch(() => null)) as { code?: string } | null;
    setState(body?.code === "ALREADY_IN_THAT_STATE" ? "pending" : "failed");
  }

  if (state === "sent") return <p className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success" data-testid="doctor-limit-requested">{t("doctors.limit.sent")}</p>;
  if (state === "pending") return <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-ink" data-testid="doctor-limit-pending">{t("doctors.limit.pending")}</p>;

  return (
    <div className="space-y-3 rounded-lg border border-border p-3" data-testid="doctor-limit-request">
      <p className="text-sm text-ink">{t("doctors.limit.explain").replace("{limit}", String(limit))}</p>
      <TextInput label={t("doctors.limit.wanted")} numeric inputMode="numeric" value={wanted} data-testid="doctor-limit-wanted" onChange={(e) => setWanted(e.target.value)} />
      <Textarea label={t("doctors.limit.note")} rows={2} value={note} data-testid="doctor-limit-note" onChange={(e) => setNote(e.target.value)} />
      {state === "failed" && <p role="alert" className="text-sm text-danger" data-testid="doctor-limit-failed">{t("doctors.limit.failed")}</p>}
      <Button size="sm" loading={state === "busy"} disabled={!Number.isInteger(requested) || requested <= limit} data-testid="doctor-limit-send" onClick={() => void send()}>
        {t("doctors.limit.send")}
      </Button>
    </div>
  );
}

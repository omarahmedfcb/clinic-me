// INVENTORY-DESIGN §6: an adjustment names a batch, a signed quantity and a reason. Down draws from the named batch; up goes into it,
// or into a new batch with an expiry, valued at the item's last price. Moving stock between branches is two adjustments.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { Modal } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { refusalText } from "../platform/refusal-text.ts";
import { adjust, loadHistory, type History, type Item } from "./inventory-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const REASONS = ["damaged", "expired", "count", "other"] as const;
const NEW_BATCH = "new";

export function AdjustDialog({ authFetch, item, branchId, onClose, onSaved }: {
  authFetch: AuthFetch; item: Item | null; branchId: string | null; onClose: () => void; onSaved: () => void;
}) {
  const { t } = useLocale();
  const [history, setHistory] = useState<History | null>(null);
  const [direction, setDirection] = useState<"down" | "up">("down");
  const [batchId, setBatchId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState<(typeof REASONS)[number]>("count");
  const [other, setOther] = useState("");
  const [expiry, setExpiry] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setHistory(null);
    setBatchId("");
    setQuantity("");
    setError(null);
    if (item !== null) void loadHistory(authFetch, item.id).then(setHistory, () => undefined);
  }, [authFetch, item]);

  const batches = (history?.batches ?? []).filter((b) => (branchId === null || b.branchId === branchId) && (direction === "up" || b.remaining > 0));
  const amount = /^\d+$/.test(quantity.trim()) ? Number(quantity.trim()) : 0;
  const text = reason === "other" ? other.trim() : t(`inventory.adjust.reason.${reason}` as TranslationKey);
  const chosen = batches.find((b) => b.id === batchId);
  const target = chosen?.branchId ?? branchId;
  const valid = amount > 0 && text !== "" && target !== null && (batchId !== "" && (batchId !== NEW_BATCH || direction === "up"));

  async function save(): Promise<void> {
    if (!valid || item === null || target === null) return;
    const result = await adjust(authFetch, { itemId: item.id, branchId: target, quantity: direction === "down" ? -amount : amount, reason: text,
      ...(batchId === NEW_BATCH ? { newBatchExpiry: expiry || null } : { batchId }) });
    if (!result.ok) return setError(refusalText(t, result.code, result.params));
    onSaved();
  }

  return (
    <Modal open={item !== null} onOpenChange={(open) => { if (!open) onClose(); }} title={t("inventory.adjust.title")} description={item?.name}
      footer={<Button onClick={() => void save()} disabled={!valid} data-testid="adjust-save">{t("inventory.save")}</Button>}>
      <div className="flex flex-col gap-3">
        <Select label={t("inventory.adjust.direction")} value={direction} onChange={(e) => { setDirection(e.target.value as "down" | "up"); setBatchId(""); }} data-testid="adjust-direction"
          options={[{ value: "down", label: t("inventory.adjust.down") }, { value: "up", label: t("inventory.adjust.up") }]} />
        <Select label={t("inventory.adjust.batch")} value={batchId} placeholder={t("inventory.adjust.batch")} onChange={(e) => setBatchId(e.target.value)} data-testid="adjust-batch"
          options={[...batches.map((b) => ({ value: b.id, label: `${b.expiryDate ?? t("inventory.noExpiry")} · ${b.remaining} ${history?.item.unit ?? ""} · ${b.branchName}` })),
            ...(direction === "up" && branchId !== null ? [{ value: NEW_BATCH, label: t("inventory.adjust.newBatch") }] : [])]} />
        {batchId === NEW_BATCH ? <TextInput label={t("inventory.expiry")} type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /> : null}
        <TextInput label={t("inventory.quantity")} numeric required value={quantity} onChange={(e) => setQuantity(e.target.value)} data-testid="adjust-quantity" />
        <Select label={t("inventory.adjust.reason")} value={reason} onChange={(e) => setReason(e.target.value as (typeof REASONS)[number])} data-testid="adjust-reason"
          options={REASONS.map((value) => ({ value, label: t(`inventory.adjust.reason.${value}` as TranslationKey) }))} />
        {reason === "other" ? <TextInput label={t("inventory.adjust.otherReason")} required maxLength={300} value={other} onChange={(e) => setOther(e.target.value)} /> : null}
        {error === null ? null : <p role="alert" className="text-sm text-danger" data-testid="adjust-error">{error}</p>}
      </div>
    </Modal>
  );
}

// EXPENSES-DESIGN: the add drawer. The branch is the one chosen at the top of the page; with several and none chosen, the drawer says so.
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { MoneyInput } from "../../design-system/MoneyInput.tsx";
import { Select, TextInput, Textarea } from "../../design-system/fields.tsx";
import { Drawer } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../platform/refusal-text.ts";
import { categoryLabel, recordExpense, uploadBill, type Category } from "./expenses-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function AddExpenseDrawer({ open, onOpenChange, authFetch, currency, today, categories, onSaved }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  authFetch: AuthFetch;
  currency: string;
  today: string;
  categories: Category[];
  onSaved: () => void;
}) {
  const { t } = useLocale();
  const [category, setCategory] = useState("");
  const [amountMinor, setAmountMinor] = useState<number | null>(null);
  const [expenseDate, setExpenseDate] = useState(today);
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const say = (code: string, params: Record<string, unknown>) =>
    code === "BRANCH_REQUIRED" ? t("expenses.chooseBranch") : refusalText(t, code, params);

  async function save(): Promise<void> {
    if (category === "" || amountMinor === null || amountMinor <= 0) return;
    setSaving(true);
    setError(null);
    try {
      let officeFileId: string | undefined;
      if (file !== null) {
        const uploaded = await uploadBill(authFetch, file);
        if (!uploaded.ok) return setError(say(uploaded.code, uploaded.params));
        officeFileId = uploaded.value.id;
      }
      const result = await recordExpense(authFetch, {
        categoryId: category, amountMinor, expenseDate, ...(note.trim() ? { note: note.trim() } : {}), ...(officeFileId ? { officeFileId } : {}),
      });
      if (!result.ok) return setError(say(result.code, result.params));
      setCategory("");
      setAmountMinor(null);
      setNote("");
      setFile(null);
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t("expenses.add")}
      footer={
        <Button onClick={() => void save()} loading={saving} disabled={category === "" || amountMinor === null || amountMinor <= 0} data-testid="expense-save">
          {t("expenses.save")}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Select
          label={t("expenses.category")}
          required
          value={category}
          placeholder={t("expenses.category")}
          onChange={(event) => setCategory(event.target.value)}
          options={categories.filter((row) => row.isActive).map((row) => ({ value: row.id, label: categoryLabel(t, row) }))}
          data-testid="expense-category"
        />
        <MoneyInput label={t("expenses.amount")} required valueMinor={amountMinor} onChangeMinor={setAmountMinor} currency={currency} data-testid="expense-amount" />
        <TextInput label={t("expenses.date")} type="date" required max={today} value={expenseDate} onChange={(event) => setExpenseDate(event.target.value)} />
        <Textarea label={t("expenses.note")} rows={2} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
        <label className="flex flex-col gap-1 text-sm text-ink">
          {t("expenses.file")}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" onChange={(event) => setFile(event.target.files?.[0] ?? null)} data-testid="expense-file" />
        </label>
        {error === null ? null : <p role="alert" className="text-sm text-danger" data-testid="expense-error">{error}</p>}
      </div>
    </Drawer>
  );
}

// EXPENSES-DESIGN §7.7: the clinic's categories. The six built-ins are marked and cannot be switched off; the clinic's own are
// added by an Arabic name and switched off rather than deleted, so past entries keep their category.
import { useState } from "react";
import { Plus, Tags } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card, DataTable, type Column } from "../../design-system/display.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { useToast } from "../../design-system/Toast.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../platform/refusal-text.ts";
import { addCategory, categoryLabel, setCategoryActive, type Category } from "./expenses-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function CategoriesPanel({ authFetch, categories, canRecord, onChanged }: {
  authFetch: AuthFetch; categories: Category[]; canRecord: boolean; onChanged: () => void;
}) {
  const { t } = useLocale();
  const toast = useToast();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function add(): Promise<void> {
    if (name.trim() === "" || busy) return;
    setBusy(true);
    const result = await addCategory(authFetch, name.trim());
    setBusy(false);
    if (!result.ok) return toast.push("error", refusalText(t, result.code, result.params));
    setName("");
    toast.push("success", t("categories.added"));
    onChanged();
  }

  async function toggle(row: Category): Promise<void> {
    const result = await setCategoryActive(authFetch, row.id, !row.isActive);
    if (!result.ok) toast.push("error", refusalText(t, result.code, result.params));
    onChanged();
  }

  const columns: Column<Category>[] = [
    { key: "name", header: t("categories.name"), render: (row) => <span className={row.isActive ? "" : "text-ink-muted"}>{categoryLabel(t, row)}</span> },
    {
      key: "kind", header: "",
      render: (row) => row.key === null ? null : <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-semibold text-primary" data-testid={`category-builtin-${row.id}`}>{t("categories.builtIn")}</span>,
    },
    {
      key: "state", header: t("categories.state"),
      render: (row) => (
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${row.isActive ? "bg-success-soft text-success" : "bg-surface-sunken text-ink-muted"}`}>
          {t(row.isActive ? "categories.active" : "categories.inactive")}
        </span>
      ),
    },
    {
      key: "actions", header: "", align: "end",
      render: (row) => canRecord && row.key === null ? (
        <Button variant="ghost" onClick={() => void toggle(row)} data-testid={`category-toggle-${row.id}`}>
          {t(row.isActive ? "categories.deactivate" : "categories.activate")}
        </Button>
      ) : null,
    },
  ];

  return (
    <Card title={t("expenses.tab.categories")} subtitle={t("categories.hint")} icon={Tags} order={0} padded={false}>
      {canRecord ? (
        <div className="flex flex-wrap items-end gap-2 px-card-x py-card-y" data-testid="category-form">
          <TextInput label={t("categories.name")} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} data-testid="category-name" />
          <Button icon={<Plus size={16} aria-hidden="true" />} onClick={() => void add()} loading={busy} disabled={name.trim() === ""} data-testid="category-add">{t("categories.add")}</Button>
        </div>
      ) : null}
      <DataTable banded columns={columns} rows={categories} rowKey={(row) => row.id} />
    </Card>
  );
}

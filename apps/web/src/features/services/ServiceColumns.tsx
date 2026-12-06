// DESIGN-SYSTEM.md v2 stage 3b: the services table's columns, split from ServicesPage for the 300-line limit; the status is a
// pill, the price is the figure the row is read for, and edit and (de)activate sit inline at the row's end.
import { useMemo } from "react";
import { Pencil, Power } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import type { Column } from "../../design-system/display.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { Service, ServiceType } from "./services-api.ts";

export function useServiceColumns({ currency, typeLabel, onEdit, onToggle }: {
  currency: string; typeLabel: (type: ServiceType) => string; onEdit: (row: Service) => void; onToggle: (row: Service) => void;
}): Column<Service>[] {
  const { t, locale } = useLocale();
  return useMemo<Column<Service>[]>(() => [
    { key: "name", header: t("services.column.name"), render: (row) => (
      <div className="flex flex-col">
        <span className="font-semibold text-ink">{locale === "ar" ? row.nameAr : row.nameEn}</span>
        <span className="text-xs text-ink-muted">{locale === "ar" ? row.nameEn : row.nameAr}</span>
      </div>
    ) },
    { key: "type", header: t("services.column.type"), render: (row) => typeLabel(row.type) },
    { key: "duration", header: t("services.column.duration"), align: "end", render: (row) => (
      <div className="flex flex-col items-end">
        <span className="numeric">{t("services.minutes").replace("{count}", String(row.durationMinutes))}</span>
        {row.bufferMinutes > 0 && <span className="numeric text-xs text-ink-muted">{t("services.buffer").replace("{count}", String(row.bufferMinutes))}</span>}
      </div>
    ) },
    { key: "price", header: t("services.column.price"), align: "end", render: (row) => (
      <span className="numeric font-semibold text-ink">{formatMinor(row.priceMinor, currency, locale)}</span>
    ) },
    { key: "status", header: t("services.column.status"), render: (row) => (
      <div className="flex flex-col gap-0.5">
        <span data-testid="service-status" className={row.isActive
          ? "inline-flex w-fit rounded-full border border-success/30 bg-success-soft px-2.5 py-0.5 text-xs font-semibold text-success"
          : "inline-flex w-fit rounded-full border border-border-strong bg-surface-sunken px-2.5 py-0.5 text-xs font-semibold text-ink-muted"}>
          {row.isActive ? t("services.active") : t("services.inactive")}
        </span>
        {row.futureAppointmentCount > 0 && (
          <span className="numeric text-xs text-ink-muted">{t("services.upcoming").replace("{count}", String(row.futureAppointmentCount))}</span>
        )}
      </div>
    ) },
    { key: "actions", header: t("services.column.actions"), align: "end", render: (row) => (
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="secondary" icon={<Pencil size={14} aria-hidden="true" />} onClick={() => onEdit(row)}>{t("services.edit")}</Button>
        <Button size="sm" variant="secondary" icon={<Power size={14} aria-hidden="true" />} onClick={() => onToggle(row)}>
          {row.isActive ? t("services.deactivate") : t("services.activate")}
        </Button>
      </div>
    ) },
  ], [t, locale, currency, typeLabel, onEdit, onToggle]);
}

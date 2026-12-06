// ATTENDANCE-DESIGN v2 §1: each branch's working week (5 or 6 days and the days it closes), its point and radius, from the map or
// «استخدم موقع هذا الجهاز». With no point the map coordinates are used; with neither, every press there is refused, saying so.
import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useToast } from "../../design-system/Toast.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { refusalText } from "../platform/refusal-text.ts";
import { locate, savePoint, type Point } from "./attendance-api.ts";
import { parseMapLink } from "./map-link.ts";
import { PointMap } from "./PointMap.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

function PointCard({ authFetch, point, onSaved }: { authFetch: AuthFetch; point: Point; onSaved: () => void }) {
  const { t } = useLocale();
  const toast = useToast();
  const [lat, setLat] = useState(point.latitude?.toString() ?? "");
  const [lng, setLng] = useState(point.longitude?.toString() ?? "");
  const [radius, setRadius] = useState(String(point.radiusM));
  const [locating, setLocating] = useState(false);
  const [weekDays, setWeekDays] = useState<5 | 6>(point.weekDays);
  const [closed, setClosed] = useState<number[]>(point.closedWeekdays);
  const [pasted, setPasted] = useState("");
  useEffect(() => { setLat(point.latitude?.toString() ?? ""); setLng(point.longitude?.toString() ?? ""); setRadius(String(point.radiusM)); }, [point]);

  async function here(): Promise<void> {
    setLocating(true);
    const found = await locate();
    setLocating(false);
    if (found.kind !== "POSITION") return toast.push("error", t(found.kind === "REFUSED" ? "attendance.location.REFUSED" : "attendance.location.UNAVAILABLE"));
    setLat(found.latitude.toFixed(6));
    setLng(found.longitude.toFixed(6));
    toast.push("success", t("attendance.pointFromDevice").replace("{m}", String(Math.round(found.accuracyM))));
  }
  async function save(): Promise<void> {
    const latitude = lat.trim() === "" ? null : Number(lat);
    const longitude = lng.trim() === "" ? null : Number(lng);
    const radiusM = Number(radius);
    if ((latitude === null) !== (longitude === null) || Number.isNaN(latitude ?? 0) || Number.isNaN(longitude ?? 0) || !Number.isInteger(radiusM) || radiusM < 25 || radiusM > 5000) {
      return toast.push("error", t("attendance.pointInvalid"));
    }
    if (closed.length !== 7 - weekDays) return toast.push("error", t("attendance.closedInvalid"));
    const outcome = await savePoint(authFetch, point.branchId, { latitude, longitude, radiusM, weekDays, closedWeekdays: closed });
    toast.push(outcome.ok ? "success" : "error", outcome.ok ? t("attendance.pointSaved") : refusalText(t, outcome.code, outcome.params));
    onSaved();
  }

  const fallback = point.latitude === null && point.mapLatitude !== null;
  const typed = (text: string) => (text.trim() === "" || Number.isNaN(Number(text)) ? null : Number(text));
  const shownLat = typed(lat) ?? (typed(lng) === null ? point.mapLatitude : null);
  const shownLng = typed(lng) ?? (typed(lat) === null ? point.mapLongitude : null);
  function paste(): void {
    const found = parseMapLink(pasted);
    if (!found.ok) return toast.push("error", t(found.reason === "SHORT_LINK" ? "attendance.pasteShortLink" : "attendance.pasteNotFound"));
    setLat(found.latitude.toFixed(6));
    setLng(found.longitude.toFixed(6));
    setPasted("");
  }
  return (
    <Card title={point.name} icon={MapPin}>
      <div className="flex flex-col gap-3" data-testid={`point-${point.branchId}`}>
        <p className="text-xs text-ink-muted">
          {point.latitude !== null ? t("attendance.pointOwn") : fallback ? t("attendance.pointFromMap") : t("attendance.pointNone")}
        </p>
        <PointMap latitude={shownLat} longitude={shownLng} radiusM={Number(radius) || 0}
          onMove={(latitude, longitude) => { setLat(latitude.toFixed(6)); setLng(longitude.toFixed(6)); }} />
        <div className="flex items-end gap-2">
          <TextInput label={t("attendance.pasteLink")} dir="ltr" value={pasted} onChange={(e) => setPasted(e.target.value)} data-testid="point-paste" />
          <Button variant="secondary" disabled={pasted.trim() === ""} onClick={paste} data-testid="point-paste-apply">{t("attendance.pasteApply")}</Button>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <TextInput label={t("attendance.latitude")} numeric inputMode="decimal" value={lat} placeholder={point.mapLatitude?.toString() ?? ""} onChange={(e) => setLat(e.target.value)} data-testid="point-lat" />
          <TextInput label={t("attendance.longitude")} numeric inputMode="decimal" value={lng} placeholder={point.mapLongitude?.toString() ?? ""} onChange={(e) => setLng(e.target.value)} data-testid="point-lng" />
          <TextInput label={t("attendance.radius")} numeric inputMode="numeric" value={radius} onChange={(e) => setRadius(e.target.value)} data-testid="point-radius" />
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm" data-testid="point-week">
          <Select label={t("attendance.weekDays")} value={String(weekDays)} data-testid="point-week-days"
            onChange={(e) => { const next = Number(e.target.value) as 5 | 6; setWeekDays(next); setClosed(next === 6 ? [5] : [5, 6]); }}
            options={[{ value: "6", label: t("attendance.weekDays.6") }, { value: "5", label: t("attendance.weekDays.5") }]} />
          <span className="text-xs text-ink-muted">{t("attendance.closedDays")}</span>
          {[0, 1, 2, 3, 4, 5, 6].map((day) => (
            <label key={day} className="flex items-center gap-1">
              <input type="checkbox" checked={closed.includes(day)} data-testid={`point-closed-${day}`}
                onChange={(e) => setClosed((all) => (e.target.checked ? [...all, day] : all.filter((d) => d !== day)))} />
              {t(`attendance.weekday.${day}` as TranslationKey)}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={locating} onClick={() => void here()} data-testid="point-here">{t("attendance.useThisDevice")}</Button>
          {point.mapLatitude !== null && point.mapLongitude !== null ? (
            <Button variant="ghost" onClick={() => { setLat(String(point.mapLatitude)); setLng(String(point.mapLongitude)); }} data-testid="point-use-map">{t("attendance.useMap")}</Button>
          ) : null}
          <Button onClick={() => void save()} data-testid="point-save">{t("attendance.save")}</Button>
        </div>
      </div>
    </Card>
  );
}

export function AttendancePointsPanel({ authFetch, points, onSaved }: { authFetch: AuthFetch; points: readonly Point[]; onSaved: () => void }) {
  return <div className="grid gap-4 min-[1200px]:grid-cols-2">{points.map((point) => <PointCard key={point.branchId} authFetch={authFetch} point={point} onSaved={onSaved} />)}</div>;
}

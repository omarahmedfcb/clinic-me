// CHARTS-DESIGN §14.1: the threshold grid, per ear, air and bone at six frequencies, each cell a dB HL value with a "masked" tick and a
// "no response" tick; blank means not tested. English and LTR, as the chart is; a refused cell shows its range under the grid.
import { FREQUENCIES, type Audiogram, type Conduction, type Ear } from "./hearing-rules.ts";

export type GridForm = Record<Ear, Record<Conduction, Record<string, { db: string; masked: boolean; noResponse: boolean }>>>;

export const formOf = (audiogram: Audiogram): GridForm => {
  const out = { right: { air: {}, bone: {} }, left: { air: {}, bone: {} } } as GridForm; // rtl-allow-physical: anatomical ears
  for (const ear of ["right", "left"] as const) for (const conduction of ["air", "bone"] as const) for (const frequency of FREQUENCIES) {
    const cell = audiogram[ear][conduction][`${frequency}`];
    out[ear][conduction][frequency] = { db: cell === undefined ? "" : String(cell.db), masked: cell?.masked ?? false, noResponse: cell?.noResponse ?? false };
  }
  return out;
};

export const audiogramOf = (form: GridForm): Audiogram => {
  const out = { right: { air: {}, bone: {} }, left: { air: {}, bone: {} } } as Audiogram; // rtl-allow-physical: anatomical ears
  for (const ear of ["right", "left"] as const) for (const conduction of ["air", "bone"] as const) {
    for (const [frequency, cell] of Object.entries(form[ear][conduction])) {
      if (cell.db.trim() === "") continue;
      out[ear][conduction][frequency as `${(typeof FREQUENCIES)[number]}`] = { db: Number(cell.db), masked: cell.masked, noResponse: cell.noResponse };
    }
  }
  return out;
};

const EAR_LABEL: Record<Ear, string> = { right: "Right ear", left: "Left ear" }; // rtl-allow-physical: anatomical ears

export function HearingGrid({ form, disabled, invalid, onChange }: { form: GridForm; disabled: boolean; invalid: string[]; onChange: (next: GridForm) => void }) {
  const set = (ear: Ear, conduction: Conduction, frequency: string, patch: Partial<GridForm[Ear][Conduction][string]>) =>
    onChange({ ...form, [ear]: { ...form[ear], [conduction]: { ...form[ear][conduction], [frequency]: { ...form[ear][conduction][frequency]!, ...patch } } } });
  return (
    <div className="grid gap-3" dir="ltr" lang="en" data-testid="hearing-grid">
      {(["right", "left"] as const).map((ear) => (
        <table key={ear} className="w-full border-collapse text-xs">
          <caption className="text-start font-semibold" style={{ color: `var(--color-ear-${ear})` }}>{EAR_LABEL[ear]}</caption>
          <thead><tr><th className="p-1 text-start" />{FREQUENCIES.map((frequency) => <th key={frequency} className="p-1">{frequency >= 1000 ? `${frequency / 1000}k` : frequency}</th>)}</tr></thead>
          <tbody>
            {(["air", "bone"] as const).map((conduction) => (
              <tr key={conduction}>
                <th className="p-1 text-start font-medium">{conduction === "air" ? "Air" : "Bone"}</th>
                {FREQUENCIES.map((frequency) => {
                  const cell = form[ear][conduction][frequency]!;
                  const at = `${ear}.${conduction}.${frequency}`;
                  return (
                    <td key={frequency} className="p-1 align-top">
                      <input type="number" step={5} min={-10} max={120} value={cell.db} disabled={disabled} aria-label={`${EAR_LABEL[ear]} ${conduction} ${frequency} Hz`}
                        aria-invalid={invalid.includes(at)} data-testid={`hearing-${at}`}
                        className={`w-14 rounded border px-1 py-0.5 ${invalid.includes(at) ? "border-danger" : "border-border"}`}
                        onChange={(event) => set(ear, conduction, String(frequency), { db: event.target.value })} />
                      <div className="mt-0.5 flex gap-1 text-[10px] text-ink-muted">
                        <label><input type="checkbox" checked={cell.masked} disabled={disabled} data-testid={`hearing-${at}-masked`} onChange={(event) => set(ear, conduction, String(frequency), { masked: event.target.checked })} /> M</label>
                        <label><input type="checkbox" checked={cell.noResponse} disabled={disabled} data-testid={`hearing-${at}-nr`} onChange={(event) => set(ear, conduction, String(frequency), { noResponse: event.target.checked })} /> NR</label>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

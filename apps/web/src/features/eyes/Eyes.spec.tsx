// CHARTS-DESIGN §12 (R2), the screens: today's examination saved for both eyes through its visit; a re-save asks for a reason first; the
// spectacle sheet prints the latest prescription's OD/OS grid signed and in diopters, and a record with none prints nothing.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { EyeRecord } from "./EyesButton.tsx";
import { EMPTY_SIDE, type EyeRow } from "./eyes-api.ts";
import { SpectacleReport, latestRx } from "./SpectacleSheet.tsx";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const side = { ...EMPTY_SIDE, vaUnaided: "6/24", vaCorrected: "6/6", iop: 15, sphere: -2.75, cylinder: -0.5, axis: 180 };
const row = (visitId: string, date: string, withRx = true): EyeRow => {
  const state = { od: withRx ? side : { ...EMPTY_SIDE, iop: 14 }, os: withRx ? { ...side, sphere: -2.5, axis: 175, iop: 16 } : EMPTY_SIDE,
    pd: withRx ? 64 : null, nearPd: withRx ? 61 : null, reason: null, recordedBy: "د. كريم", recordedAt: `${date}T09:00:00.000Z` };
  return { visitId, appointmentId: `a-${visitId}`, date, draft: false, current: state, trail: [state] };
};
const record = (rows: EyeRow[], currentVisit: unknown = null) => ({ patientId: "p1", rows, currentVisit }) as never;

afterEach(cleanup);

describe("the eye record", () => {
  test("today's examination is saved for both eyes through its visit; a saved row asks for a reason before Save is offered", async () => {
    const posts: Array<Record<string, unknown>> = [];
    const authFetch = vi.fn(async (_path: string, init?: RequestInit) => { posts.push(JSON.parse(String(init?.body)) as Record<string, unknown>); return json(record([row("v1", "2025-11-10")])); });
    render(<LocaleProvider><EyeRecord authFetch={authFetch} readOnly={false} record={record([row("v1", "2025-11-10")], { visitId: "today", appointmentId: "a-today", date: "2026-11-18" })} onRecord={() => undefined} /></LocaleProvider>);
    fireEvent.click(screen.getByTestId("eye-toggle-new"));
    fireEvent.change(screen.getByTestId("eye-od-vaUnaided-new"), { target: { value: "6/18" } });
    fireEvent.change(screen.getByTestId("eye-od-sphere-new"), { target: { value: "-3" } });
    fireEvent.change(screen.getByTestId("eye-os-iop-new"), { target: { value: "17" } });
    fireEvent.change(screen.getByTestId("eye-pd-distance-new"), { target: { value: "63.5" } });
    fireEvent.click(screen.getByTestId("eye-save-new"));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ appointmentId: "a-today", od: { vaUnaided: "6/18", sphere: -3, axis: null }, os: { iop: 17 }, pd: 63.5, nearPd: null });
    expect(posts[0]?.["od"]).not.toHaveProperty("pd");

    fireEvent.click(screen.getByTestId("eye-toggle-v1"));
    fireEvent.change(screen.getByTestId("eye-od-sphere-v1"), { target: { value: "-3" } });
    expect((screen.getByTestId("eye-save-v1") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("eye-reason-v1"), { target: { value: "Retinoscopy repeated" } });
    fireEvent.click(screen.getByTestId("eye-save-v1"));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]).toMatchObject({ visitId: "v1", reason: "Retinoscopy repeated", od: { sphere: -3 } });
  });

  test("a PD of 30 and an ADD of −0.75 together: each refused at once, under its own input, with its range", async () => {
    const authFetch = vi.fn(async () => new Response(JSON.stringify({ code: "FIELD_OUT_OF_RANGE", params: { fields: ["os.add", "pd"] } }), { status: 422, headers: { "content-type": "application/json" } }));
    render(<LocaleProvider><EyeRecord authFetch={authFetch} readOnly={false} record={record([], { visitId: "today", appointmentId: "a-today", date: "2026-11-18" })} onRecord={() => undefined} /></LocaleProvider>);
    fireEvent.click(screen.getByTestId("eye-toggle-new"));
    fireEvent.change(screen.getByTestId("eye-pd-distance-new"), { target: { value: "30" } });
    fireEvent.change(screen.getByTestId("eye-os-add-new"), { target: { value: "-0.75" } });
    fireEvent.click(screen.getByTestId("eye-save-new"));
    const under = (testId: string) => screen.getByTestId(testId).closest("label, div")?.parentElement?.textContent ?? "";
    await waitFor(() => expect(under("eye-pd-distance-new")).toContain("المسافة بين الحدقتين: من 40 إلى 80 مم"));
    expect(under("eye-os-add-new")).toContain("إضافة القراءة (ADD): من");
    expect(under("eye-os-add-new")).toContain("+0.25");
    expect(under("eye-od-add-new")).not.toContain("إضافة القراءة (ADD): من");
    expect(document.body.textContent).not.toContain("غير مقبولة");
    expect(JSON.parse(String((authFetch.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toMatchObject({ pd: 30, os: { add: -0.75 } });
  });
});

describe("the spectacle prescription sheet", () => {
  test("it prints the latest prescription, signed diopters and the axis in degrees, OD then OS", () => {
    const shown = latestRx(record([row("v2", "2026-11-18", false), row("v1", "2025-11-10")]));
    render(<SpectacleReport row={shown} patientName="منى" clinic={null} logo={null} />);
    expect(screen.getByTestId("spectacle-OD").textContent).toBe("OD−2.75−0.50180°");
    expect(screen.getByTestId("spectacle-OS").textContent).toBe("OS−2.50−0.50175°");
    expect(screen.getByTestId("spectacle-pd").textContent).toBe("PD 64 mm · Near PD 61 mm");
    expect(screen.getByTestId("spectacle-sheet").getAttribute("data-empty")).toBeNull();
  });

  test("a record with no prescription is an empty sheet, so it never prints", () => {
    render(<SpectacleReport row={latestRx(record([row("v2", "2026-11-18", false)]))} patientName="منى" clinic={null} logo={null} />);
    expect(screen.getByTestId("spectacle-sheet").getAttribute("data-empty")).toBe("true");
    expect(screen.queryByTestId("spectacle-grid")).toBeNull();
  });
});

// CHARTS-DESIGN §17: the link opens the same sheet the doctor prints, from the content as sent; a held send says why in words; a send
// without consent is refused and claims nothing was sent.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { EMPTY_SIDE, type EyeRecord } from "../eyes/eyes-api.ts";
import { SpectacleReport, latestRx } from "../eyes/SpectacleSheet.tsx";
import { SendSheetButton } from "./SendSheetButton.tsx";
import { SentSheetPage } from "./SentSheetPage.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const side = { ...EMPTY_SIDE, vaUnaided: "6/24", vaCorrected: "6/6", iop: 15, sphere: -2.75, cylinder: -0.5, axis: 180 };
const state = { od: side, os: { ...side, sphere: -2.5, axis: 175 }, pd: 64, nearPd: 61, reason: null, recordedBy: "د. كريم", recordedAt: "2026-11-18T09:00:00.000Z" };
const eyes = { patientId: "p1", currentVisit: null, rows: [{ visitId: "v1", appointmentId: "a1", date: "2026-11-18", draft: false, current: state, trail: [state] }] } as unknown as EyeRecord;
const clinic = { name: "عيادة النيل", address: "القاهرة", phone: "+20221234567", hasLogo: false } as never;
const patient = { patientId: "p1", fileNumber: 12, fullNameAr: "منى السيد", fullNameEn: null, nameSearchLatin: null, dateOfBirth: "1990-01-01", gender: "FEMALE", phoneE164: "+201001234567" };
const stored = { kind: "SPECTACLES", content: { record: eyes, patient, printedOn: "2026-11-18" }, clinic, doctor: {}, images: { logo: null, signature: null, stamp: null }, currency: "EGP" };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.pushState({}, "", "/"); });

describe("the sent sheet's link", () => {
  test("it opens the same sheet the doctor prints, drawn from the content as sent", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(stored)));
    window.history.pushState({}, "", "/s/tok-1");
    render(<SentSheetPage />);
    const opened = await screen.findByTestId("spectacle-sheet");
    const fromLink = opened.outerHTML;
    cleanup();
    render(<SpectacleReport row={latestRx(eyes)} patientName="منى السيد" clinic={clinic} logo={null} />);
    expect(fromLink).toBe(screen.getByTestId("spectacle-sheet").outerHTML);
    expect(fromLink).toContain("−2.75");
  });

  test("a link that does not open says so, and shows no sheet", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ code: "NOT_FOUND" }, 404)));
    window.history.pushState({}, "", "/s/tok-2");
    render(<SentSheetPage />);
    expect((await screen.findByTestId("sheet-gone")).textContent).toContain("غير صالح");
    expect(screen.queryByTestId("spectacle-sheet")).toBeNull();
  });
});

describe("«إرسال واتساب»", () => {
  const button = (respond: () => Response) => {
    const authFetch = vi.fn(async (path: string) => (path.startsWith("/api/patient-sheets?") ? json([]) : respond()));
    render(<LocaleProvider><SendSheetButton authFetch={authFetch} appointmentId="a1" kind="SPECTACLES" /></LocaleProvider>);
    fireEvent.click(screen.getByTestId("send-SPECTACLES"));
    return authFetch;
  };

  test("a send held for no WhatsApp connection says so in words, and is not called sent", async () => {
    button(() => json({ id: "s1", state: "HELD_NO_CONNECTION" }, 201));
    await waitFor(() => expect(screen.getByTestId("send-SPECTACLES-line").textContent).toContain("العيادة غير متصلة بواتساب"));
    expect(screen.getByTestId("send-SPECTACLES-line").textContent).not.toContain("أُرسل إلى");
  });

  test("a send held for an unapproved template says so", async () => {
    button(() => json({ id: "s2", state: "HELD_TEMPLATE" }, 201));
    await waitFor(() => expect(screen.getByTestId("send-SPECTACLES-line").textContent).toContain("في انتظار اعتماد واتساب"));
  });

  test("a send without consent is refused, says nothing was sent, and posts the visit and the sheet only", async () => {
    const authFetch = button(() => json({ code: "SHEET_SEND_NO_CONSENT", params: {} }, 422));
    expect((await screen.findByRole("alert")).textContent).toContain("فلم يُرسَل شيء");
    const post = authFetch.mock.calls.find(([path]) => path === "/api/patient-sheets/send") as unknown as [string, RequestInit];
    expect(JSON.parse(String(post[1].body))).toEqual({ appointmentId: "a1", kind: "SPECTACLES" });
  });
});

// ATTENDANCE-DESIGN v2 §3-4: the staff page's share. Consent first, then one face, then two buttons; a press sends the position, the
// camera's answer, the face distance and the selfie; each refusal is shown in its own words; a mismatch is sent, not refused.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../../i18n/locale-context.tsx";
import { t } from "../../../i18n/strings.ts";
import { StaffLinkPage } from "./StaffLinkPage.tsx";
import type { StaffHome } from "./staff-link-api.ts";

const TOKEN = "a".repeat(43);
const ENROLLED = Array.from({ length: 128 }, () => 0.1);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const home = (over: Partial<StaffHome> = {}): StaffHome => ({
  fullName: "منى سعيد", branchName: "الفرع الرئيسي", consented: true, consentVersion: "v", enrolled: true, descriptor: ENROLLED, threshold: 0.55,
  shift: { start: "09:00", end: "17:00" }, open: false, sessions: [], requests: [], history: [], ...over,
});
const INSIDE = { kind: "POSITION" as const, latitude: 30.045, longitude: 31.236, accuracyM: 20 };

function renderPage(options: { state?: StaffHome | { code: string }; press?: (body: Record<string, unknown>) => Response; descriptor?: number[] | null; cameraOk?: boolean } = {}) {
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const path = String(input).replace(`/api/public/staff-link/${TOKEN}`, "");
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
      posts.push({ path, body });
      if (path === "/press") return options.press?.(body) ?? json({ direction: body["direction"], at: "2026-11-24T07:02:00Z", distanceM: 40, faceMatch: "MATCHED" });
      return json({ ok: true }, path === "/requests" ? 201 : 200);
    }
    const state = options.state ?? home();
    return "code" in state ? json({ code: state.code, params: {} }, 403) : json(state);
  }));
  const engine = { describe: vi.fn(async () => (options.descriptor === undefined ? ENROLLED.map((v) => v + 0.01) : options.descriptor)) };
  const camera = vi.fn(async () => (options.cameraOk === false ? { ok: false as const } : { ok: true as const, stream: { getTracks: () => [] } as unknown as MediaStream }));
  const capture = () => ({ canvas: document.createElement("canvas"), jpeg: "/9j/4AAQ" });
  render(<LocaleProvider><StaffLinkPage token={TOKEN} engine={engine} camera={camera} locate={async () => INSIDE} capture={capture} /></LocaleProvider>);
  return { posts, engine };
}
const press = async (button: "press-in" | "press-out") => {
  fireEvent.click(await screen.findByTestId(button));
  fireEvent.click(await screen.findByTestId("camera-capture"));
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("the staff page", () => {
  test("another device sees why it is refused, and nothing else", async () => {
    renderPage({ state: { code: "STAFF_LINK_OTHER_DEVICE" } });
    expect((await screen.findByTestId("staff-blocked")).textContent).toBe(t("refusal.STAFF_LINK_OTHER_DEVICE"));
    expect(screen.queryByTestId("press-in")).toBeNull();
  });

  test("the consent screen comes first, and agreeing sends it", async () => {
    const { posts } = renderPage({ state: home({ consented: false, enrolled: false }) });
    expect(screen.queryByTestId("press-in")).toBeNull();
    fireEvent.click(await screen.findByTestId("consent-agree"));
    await waitFor(() => expect(posts.map((p) => p.path)).toEqual(["/consent"]));
  });

  test("enrolment sends one face photo with its descriptor; a frame with no face is not sent and says so", async () => {
    const enrol = renderPage({ state: home({ enrolled: false, descriptor: null }) });
    fireEvent.click(await screen.findByTestId("enrol-start"));
    fireEvent.click(await screen.findByTestId("camera-capture"));
    await waitFor(() => expect(enrol.posts[0]).toMatchObject({ path: "/enrol", body: { photo: "/9j/4AAQ", descriptor: expect.any(Array) } }));
    cleanup();
    const none = renderPage({ state: home({ enrolled: false, descriptor: null }), descriptor: null });
    fireEvent.click(await screen.findByTestId("enrol-start"));
    fireEvent.click(await screen.findByTestId("camera-capture"));
    expect((await screen.findByTestId("staff-message")).textContent).toBe(t("refusal.PRESS_NO_FACE"));
    expect(none.posts).toEqual([]);
  });

  test("a check-in sends the position, the granted camera, the face distance and the selfie, and shows the time", async () => {
    const { posts } = renderPage();
    await press("press-in");
    await waitFor(() => expect(posts[0]?.path).toBe("/press"));
    expect(posts[0]!.body).toMatchObject({ direction: "IN", location: INSIDE, camera: "GRANTED", selfie: "/9j/4AAQ", face: { found: true } });
    expect((posts[0]!.body["face"] as { distance: number }).distance).toBeCloseTo(Math.sqrt(128 * 0.0001), 5);
    expect((await screen.findByTestId("staff-message")).textContent).toContain(t("staffPage.doneIn").split("{time}")[0]!.trim());
  });

  test("a face that does not match is still sent, with its distance, and the press goes through", async () => {
    const { posts } = renderPage({ descriptor: ENROLLED.map((v) => v + 0.2) });
    await press("press-in");
    await waitFor(() => expect(posts[0]?.path).toBe("/press"));
    expect((posts[0]!.body["face"] as { distance: number }).distance).toBeGreaterThan(0.55);
    expect((await screen.findByTestId("staff-message")).getAttribute("role")).toBe("status");
  });

  test.each([
    ["PRESS_OUTSIDE_RADIUS", { actual: 1043 }],
    ["PRESS_LOCATION_REFUSED", {}],
    ["PRESS_LOCATION_UNAVAILABLE", {}],
    ["PRESS_LOCATION_INACCURATE", {}],
    ["PRESS_NO_FACE", {}],
  ])("the server's %s is shown in its own words", async (code, params) => {
    renderPage({ press: () => json({ code, params }, 422) });
    await press("press-in");
    const expected = t(`refusal.${code}` as never).replace("{actual}", String((params as { actual?: number }).actual ?? ""));
    expect((await screen.findByTestId("staff-message")).textContent).toBe(expected);
  });

  test("a refused camera is sent as refused, with no selfie, so the server records that reason", async () => {
    const { posts } = renderPage({ cameraOk: false, press: () => json({ code: "PRESS_CAMERA_REFUSED", params: {} }, 422) });
    fireEvent.click(await screen.findByTestId("press-in"));
    await waitFor(() => expect(posts[0]?.body).toMatchObject({ camera: "REFUSED", selfie: null, face: { found: false } }));
    expect((await screen.findByTestId("staff-message")).textContent).toBe(t("refusal.PRESS_CAMERA_REFUSED"));
  });

  test("an open session offers only the check-out", async () => {
    renderPage({ state: home({ open: true, sessions: [{ inAt: "2026-11-24T07:00:00Z", outAt: null, faceMismatch: false }] }) });
    expect(((await screen.findByTestId("press-in")) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("press-out") as HTMLButtonElement).disabled).toBe(false);
  });

  test("a request goes in with its kind, date and note, and the page lists each request's status", async () => {
    const { posts } = renderPage({ state: home({ requests: [{ id: "r1", kind: "LEAVE", clinicDate: "2026-12-01", expectedTime: null, note: null, status: "REJECTED", decisionNote: "ضغط عمل" }] }) });
    expect((await screen.findByTestId("request-REJECTED")).textContent).toContain("ضغط عمل");
    fireEvent.click(screen.getByTestId("request-open"));
    fireEvent.change(await screen.findByTestId("request-note"), { target: { value: "سفر" } });
    fireEvent.click(screen.getByTestId("request-send"));
    await waitFor(() => expect(posts[0]).toMatchObject({ path: "/requests", body: { kind: "LEAVE", note: "سفر" } }));
  });
});

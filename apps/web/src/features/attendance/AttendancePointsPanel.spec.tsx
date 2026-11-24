// ATTENDANCE-DESIGN v2 §1 (the v2 preview ruling): the point on a map. Leaflet loads only on the settings tab; a pasted link and the
// device's position move the pin and centre the map; the circle follows the radius; the numeric fields stay editable.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { TimesheetPage } from "./TimesheetPage.tsx";

const calls = vi.hoisted(() => ({ map: 0, marker: [] as unknown[], radius: [] as number[], view: [] as unknown[] }));
vi.mock("leaflet/dist/leaflet.css", () => ({}));
vi.mock("leaflet", () => {
  const layer = () => ({ addTo: () => layer(), on: () => undefined });
  const api = {
    map: () => { calls.map += 1; return { on: () => undefined, remove: () => undefined, getZoom: () => 17, setView: (at: unknown) => calls.view.push(at) }; },
    tileLayer: () => layer(),
    divIcon: () => ({}),
    marker: () => ({ addTo() { return this; }, on: () => undefined, getLatLng: () => ({ lat: 0, lng: 0 }), setLatLng: (at: unknown) => calls.marker.push(at) }),
    circle: () => ({ addTo() { return this; }, setLatLng: () => undefined, setRadius: (r: number) => calls.radius.push(r) }),
  };
  return { default: api };
});

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const POINT = { branchId: "b1", name: "الفرع الرئيسي", latitude: 30.0444, longitude: 31.2357, radiusM: 200, mapLatitude: null, mapLongitude: null, weekDays: 6, closedWeekdays: [5] };

function renderSheet() {
  const authFetch = vi.fn(async (path: string) => (path === "/api/attendance/branches" ? json([POINT]) : json([])));
  render(<LocaleProvider><ToastProvider>
    <TimesheetPage authFetch={authFetch} currency="EGP" canPay={false} isOwner={false} readOnly={false} now={new Date("2026-10-15T10:00:00Z")} />
  </ToastProvider></LocaleProvider>);
}

afterEach(() => { cleanup(); calls.map = 0; calls.marker.length = 0; calls.radius.length = 0; calls.view.length = 0; });

describe("the attendance point on a map", () => {
  test("Leaflet is not loaded on the grid, only on the branch-settings tab", async () => {
    renderSheet();
    await screen.findByTestId("sheet-tab-points");
    expect(calls.map).toBe(0);
    fireEvent.click(screen.getByTestId("sheet-tab-points"));
    await waitFor(() => expect(calls.map).toBe(1));
  });

  test("a pasted Google Maps link moves the pin and fills the fields, which stay editable", async () => {
    renderSheet();
    fireEvent.click(await screen.findByTestId("sheet-tab-points"));
    await waitFor(() => expect(calls.map).toBe(1));
    fireEvent.change(screen.getByTestId("point-paste"), { target: { value: "https://www.google.com/maps/@30.05,31.24,17z" } });
    fireEvent.click(screen.getByTestId("point-paste-apply"));
    expect((screen.getByTestId("point-lat") as HTMLInputElement).value).toBe("30.050000");
    await waitFor(() => expect(calls.marker).toContainEqual([30.05, 31.24]));
    fireEvent.change(screen.getByTestId("point-lng"), { target: { value: "31.25" } });
    await waitFor(() => expect(calls.marker).toContainEqual([30.05, 31.25]));
  });

  test("the circle follows the radius field", async () => {
    renderSheet();
    fireEvent.click(await screen.findByTestId("sheet-tab-points"));
    await waitFor(() => expect(calls.map).toBe(1));
    fireEvent.change(screen.getByTestId("point-radius"), { target: { value: "350" } });
    await waitFor(() => expect(calls.radius).toContain(350));
  });

  test("this device's location centres the map on it", async () => {
    Object.defineProperty(navigator, "geolocation", { configurable: true,
      value: { getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 30.06, longitude: 31.22, accuracy: 15 } } as GeolocationPosition) } });
    renderSheet();
    fireEvent.click(await screen.findByTestId("sheet-tab-points"));
    await waitFor(() => expect(calls.map).toBe(1));
    fireEvent.click(screen.getByTestId("point-here"));
    await waitFor(() => expect(calls.view).toContainEqual([30.06, 31.22]));
  });

  test("a short link is refused with what to do instead", async () => {
    renderSheet();
    fireEvent.click(await screen.findByTestId("sheet-tab-points"));
    fireEvent.change(await screen.findByTestId("point-paste"), { target: { value: "https://maps.app.goo.gl/AbC123" } });
    fireEvent.click(screen.getByTestId("point-paste-apply"));
    expect(await screen.findByText(t("attendance.pasteShortLink"))).toBeTruthy();
  });
});

// The #332 review (2026-11-30): a user's avatar is their uploaded photo wherever one exists, initials only as the fallback; the
// doctors' day draws each doctor's, and the sidebar's own photo follows an upload on «بياناتي» without a reload. Patients keep initials.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { DoctorsDayCard } from "../home/DeskCards.tsx";
import { announcePhotoChanged, useUserPhoto } from "./use-user-photo.ts";

let stored = new Set<string>();
const api = vi.fn(async (path: string) => {
  const member = /\/api\/staff\/([^/]+)\/photo$/.exec(path)?.[1];
  return member !== undefined && stored.has(member) ? new Response(new Blob(["x"], { type: "image/png" })) : new Response(null, { status: 404 });
});
vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<typeof import("../auth/session.tsx")>("../auth/session.tsx");
  return { ...actual, useSession: () => ({ authFetch: api }) };
});

beforeEach(() => { vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:photo"); vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); api.mockClear(); stored = new Set(); });

describe("users' photos", () => {
  test("the doctors' day shows a doctor's uploaded photo, and initials for one without", async () => {
    stored = new Set(["m1"]);
    render(<LocaleProvider><DoctorsDayCard order={0} onNavigate={vi.fn()} specialties={new Map()}
      doctors={new Map([["d1", { membershipId: "m1", hasPhoto: true }], ["d2", { membershipId: "m2", hasPhoto: false }]])}
      perDoctor={[{ doctorId: "d1", doctorName: "Amal", count: 2 }, { doctorId: "d2", doctorName: "Omar", count: 1 }]} /></LocaleProvider>);
    const list = screen.getByTestId("home-desk-per-doctor");
    await waitFor(() => expect(list.querySelectorAll("img").length).toBe(1));
    expect(list.querySelector("img")?.getAttribute("title")).toBe("Amal");
    expect(screen.getAllByTestId("avatar-initials").map((node) => node.textContent)).toEqual(["O"]);
  });

  test("a photo uploaded on «بياناتي» reaches every avatar of that user without a reload", async () => {
    function Probe() { return <span data-testid="probe">{useUserPhoto("m1") ?? "none"}</span>; }
    render(<Probe />);
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("probe").textContent).toBe("none");
    stored.add("m1");
    act(() => announcePhotoChanged("m1"));
    await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe("blob:photo"));
  });
});

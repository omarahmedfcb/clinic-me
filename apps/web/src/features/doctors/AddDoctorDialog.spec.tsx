// Release D: the add-doctor dialog's "this admin is also a doctor" path, and reception shown but not choosable.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { translate } from "../../i18n/strings.ts";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { AddDoctorDialog } from "./AddDoctorDialog.tsx";

const ME: CurrentUser = {
  user: { id: "u1", fullName: "Admin", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "ADMIN", memberships: [], permissions: { "users.manage": "full" },
};

const member = (membershipId: string, role: string) => ({ membershipId, userId: `u-${membershipId}`, fullName: `Person ${membershipId}`, email: null, phoneE164: "+201111111111", role, status: "ACTIVE", hasDoctorRecord: false });

function renderDialog() {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify([member("a", "ADMIN"), member("r", "RECEPTIONIST"), member("d", "DOCTOR")]), { status: 200, headers: { "content-type": "application/json" } })));
  render(
    <LocaleProvider>
      <SessionProvider initialToken="token" initialMe={ME} onSignedOut={() => {}}>
        <AddDoctorDialog open onOpenChange={() => {}} onCreated={() => {}} />
      </SessionProvider>
    </LocaleProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("adding a doctor (release D)", () => {
  test("reception is listed but cannot be chosen; an admin and a doctor can", async () => {
    renderDialog();
    const option = async (value: string) => (await screen.findByRole("option", { name: new RegExp(`Person ${value}`) })) as HTMLOptionElement;
    expect((await option("r")).disabled).toBe(true);
    expect((await option("a")).disabled).toBe(false);
    expect((await option("d")).disabled).toBe(false);
  });

  test("choosing an admin says they keep the administration and become a doctor for their own patients", async () => {
    renderDialog();
    await screen.findByRole("option", { name: /Person a/ });
    expect(screen.queryByTestId("admin-also-doctor")).toBeNull();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "a" } });
    expect(screen.getByTestId("admin-also-doctor").textContent?.length ?? 0).toBeGreaterThan(20);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "d" } });
    expect(screen.queryByTestId("admin-also-doctor")).toBeNull();
  });
});

describe("at the clinic's doctor limit (G1c)", () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  function renderAtLimit(requestAnswer: Response) {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/api/doctors") && init?.method === "POST") return json({ code: "DOCTOR_LIMIT_REACHED", params: { limit: 3 } }, 422);
      if (String(url).endsWith("/api/doctor-limit-requests")) return requestAnswer;
      return json([member("d", "DOCTOR")]);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <LocaleProvider>
        <SessionProvider initialToken="token" initialMe={ME} onSignedOut={() => {}}>
          <AddDoctorDialog open onOpenChange={() => {}} onCreated={() => {}} />
        </SessionProvider>
      </LocaleProvider>,
    );
    return fetchMock;
  }
  async function tryToAdd(): Promise<void> {
    await screen.findByRole("option", { name: /Person d/ });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "d" } });
    const [title, specialty, license] = screen.getAllByRole("textbox");
    fireEvent.change(title!, { target: { value: "د." } });
    fireEvent.change(specialty!, { target: { value: "جلدية" } });
    fireEvent.change(license!, { target: { value: "L-9" } });
    fireEvent.click(screen.getByRole("button", { name: translate("ar", "doctors.add.confirm") }));
  }

  test("a refusal for the limit is said in words and offers the request, which asks for one more by default", async () => {
    const fetchMock = renderAtLimit(json({ id: "r1", requestedLimit: 4, status: "PENDING" }, 201));
    await tryToAdd();
    expect((await screen.findByRole("alert")).textContent).toContain("3");
    fireEvent.click(await screen.findByTestId("doctor-limit-send"));
    expect(await screen.findByTestId("doctor-limit-requested")).toBeTruthy();
    const sent = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/api/doctor-limit-requests"))!;
    expect(JSON.parse(String(sent[1]!.body))).toEqual({ requestedLimit: 4 });
  });

  test("a request already pending is said plainly, not as a failure", async () => {
    renderAtLimit(json({ code: "ALREADY_IN_THAT_STATE", params: { status: "PENDING" } }, 422));
    await tryToAdd();
    fireEvent.click(await screen.findByTestId("doctor-limit-send"));
    expect(await screen.findByTestId("doctor-limit-pending")).toBeTruthy();
    expect(screen.queryByTestId("doctor-limit-failed")).toBeNull();
  });
});

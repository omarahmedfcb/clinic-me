import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { PlatformConsole } from "./PlatformConsole.tsx";

/**
 * «لوحة المشغّل» — pilot-readiness 0b–0f.
 *
 * The wall is the server's, and `platform-isolation.integration.spec.ts` holds it. What this screen
 * owes: it must not render a confident empty list out of a failed read, it must show a one-time
 * password exactly once, and it must offer a reset only for somebody the server would accept.
 */

const CLINIC = {
  tenantId: "11111111-1111-4111-8111-111111111111",
  name: "عيادة النيل",
  slug: "nile-family-clinic",
  currency: "EGP",
  timezone: "Africa/Cairo",
  status: "ACTIVE",
  suspensionReason: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  lastActivity: "2026-09-10T09:00:00.000Z",
  patients: 214,
  doctors: 3,
  staff: 6,
  appointmentsThisMonth: 88,
  plan: { doctors: 3, monthlyMinor: 330_000, includedMessages: 2_400, setupMinor: 350_000 },
  admins: [{ userId: "aaaa1111-1111-4111-8111-111111111111", fullName: "منى سيد فهمي", role: "ADMIN" }],
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** Signs the operator in, then hands control to the caller's handler for everything after. */
function renderConsole(handler: (path: string, init?: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (String(path).endsWith("/platform/login")) {
      return json({ accessToken: "operator-token", fullName: "مشغّل المنصة" });
    }
    return handler(String(path), init);
  });
  vi.stubGlobal("fetch", fetchMock);

  render(
    <LocaleProvider>
      <PlatformConsole />
    </LocaleProvider>,
  );
  return fetchMock;
}

async function signIn(): Promise<void> {
  fireEvent.change(await screen.findByTestId("operator-identifier"), { target: { value: "+201000000000" } });
  fireEvent.change(screen.getByTestId("operator-password"), { target: { value: "x" } });
  fireEvent.click(screen.getByTestId("operator-sign-in"));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the platform console", () => {
  test("it asks the operator to sign in before anything else", async () => {
    renderConsole(async () => json({ clinics: [] }));
    expect(await screen.findByTestId("platform-login")).toBeTruthy();
    expect(screen.queryByTestId("clinic-list")).toBeNull();
  });

  test("the list shows size, plan and last activity", async () => {
    renderConsole(async () => json({ clinics: [CLINIC] }));
    await signIn();

    const list = await screen.findByTestId("clinic-list");
    expect(list.textContent).toContain("عيادة النيل");
    expect(list.textContent).toContain("214");
    // The plan is 1,500 + 2 × 900 = 3,300 EGP, rendered as money by the shared formatter.
    expect(list.textContent).toContain("3,300");
  });

  test("a failed read says so, and never renders an empty list of clinics", async () => {
    renderConsole(async (path) =>
      path.includes("/platform/clinics") ? json({ code: "INTERNAL", params: {} }, 500) : json({}),
    );
    await signIn();
    expect(await screen.findByTestId("platform-failed")).toBeTruthy();
    expect(screen.queryByTestId("clinic-list")).toBeNull();
  });

  /** **The clinic's own country is the phone-parsing hint** — §18b, and a column since 0b. */
  test("the country travels with the creation", async () => {
    const fetchMock = renderConsole(async (path, init) => {
      if (init?.method === "POST" && path.endsWith("/platform/clinics")) {
        return json({ tenantId: "t1", adminUserId: "u1", temporaryPassword: "Temp1234abcd" });
      }
      return json({ clinics: [CLINIC] });
    });
    await signIn();

    fireEvent.click(await screen.findByTestId("new-clinic"));
    fireEvent.change(screen.getByTestId("clinic-country"), { target: { value: "SA" } });
    for (const [id, value] of [
      ["clinic-name", "عيادة الرياض"],
      ["clinic-slug", "riyadh-clinic"],
      ["clinic-address", "شارع"],
      ["clinic-phone", "+966500000001"],
      ["admin-name", "مديرة"],
      ["admin-phone", "+966500000002"],
    ] as const) {
      fireEvent.change(screen.getByTestId(id), { target: { value } });
    }
    fireEvent.click(screen.getByTestId("create-clinic"));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([path, init]) =>
          String(path).endsWith("/platform/clinics") && (init as RequestInit | undefined)?.method === "POST",
      );
      expect(call).toBeDefined();
      // A Saudi clinic parses its own numbers as SA, not against one process-wide default.
      expect(JSON.parse((call as [string, RequestInit])[1].body as string)).toMatchObject({ country: "SA" });
    });
  });

  test("creating a clinic shows the password once, and it is dismissible", async () => {
    renderConsole(async (path, init) => {
      if (init?.method === "POST" && path.endsWith("/platform/clinics")) {
        return json({ tenantId: "t1", adminUserId: "u1", temporaryPassword: "Temp1234abcd" });
      }
      return json({ clinics: [CLINIC] });
    });
    await signIn();

    fireEvent.click(await screen.findByTestId("new-clinic"));
    for (const [id, value] of [
      ["clinic-name", "عيادة جديدة"],
      ["clinic-slug", "new-clinic"],
      ["clinic-address", "شارع"],
      ["clinic-phone", "+201000000001"],
      ["admin-name", "مديرة"],
      ["admin-phone", "+201000000002"],
    ] as const) {
      fireEvent.change(screen.getByTestId(id), { target: { value } });
    }
    fireEvent.click(screen.getByTestId("create-clinic"));

    const shown = await screen.findByTestId("issued-password");
    expect(shown.textContent).toBe("Temp1234abcd");

    fireEvent.click(screen.getByTestId("dismiss-password"));
    await waitFor(() => expect(screen.queryByTestId("issued-password")).toBeNull());
  });

  test("a refusal is rendered as its sentence, not swallowed", async () => {
    renderConsole(async (path, init) => {
      if (init?.method === "POST" && path.endsWith("/platform/clinics")) {
        return json({ code: "SLUG_TAKEN", params: { name: "nile-family-clinic" } }, 400);
      }
      return json({ clinics: [CLINIC] });
    });
    await signIn();

    fireEvent.click(await screen.findByTestId("new-clinic"));
    for (const [id, value] of [
      ["clinic-name", "عيادة"],
      ["clinic-slug", "nile-family-clinic"],
      ["clinic-address", "شارع"],
      ["clinic-phone", "+201000000001"],
      ["admin-name", "مديرة"],
      ["admin-phone", "+201000000002"],
    ] as const) {
      fireEvent.change(screen.getByTestId(id), { target: { value } });
    }
    fireEvent.click(screen.getByTestId("create-clinic"));

    const refusal = await screen.findByTestId("platform-refusal");
    expect(refusal.textContent).toContain("nile-family-clinic");
  });

  /** **A reset is offered only for an admin the server would accept.** */
  test("there is a reset button for the admin and none for anybody else", async () => {
    renderConsole(async () => json({ clinics: [CLINIC] }));
    await signIn();
    await screen.findByTestId("clinic-list");

    expect(screen.getByTestId(`reset-${CLINIC.admins[0]?.userId ?? ""}`)).toBeTruthy();
    // One admin on the fixture, so exactly one button — a doctor is not in `admins` at all.
    expect(screen.getAllByText("كلمة مرور مؤقتة للمدير")).toHaveLength(1);
  });

  test("suspending asks for a reason and sends it", async () => {
    vi.spyOn(window, "prompt").mockReturnValue("لم تُسدَّد الاشتراكات");
    const fetchMock = renderConsole(async (path, init) => {
      if (init?.method === "POST" && path.includes("/suspension")) return json({ status: "SUSPENDED" });
      return json({ clinics: [CLINIC] });
    });
    await signIn();

    fireEvent.click(await screen.findByTestId(`suspend-${CLINIC.tenantId}`));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([path, init]) =>
        String(path).includes("/suspension") && (init as RequestInit | undefined)?.method === "POST",
      );
      expect(call).toBeDefined();
      const body = JSON.parse((call as [string, RequestInit])[1].body as string) as Record<string, unknown>;
      expect(body).toMatchObject({ suspended: true, reason: "لم تُسدَّد الاشتراكات" });
    });
  });

  test("a cancelled reason sends nothing at all", async () => {
    vi.spyOn(window, "prompt").mockReturnValue(null);
    const fetchMock = renderConsole(async () => json({ clinics: [CLINIC] }));
    await signIn();

    fireEvent.click(await screen.findByTestId(`suspend-${CLINIC.tenantId}`));
    await waitFor(() => expect(screen.getByTestId("clinic-list")).toBeTruthy());

    expect(
      fetchMock.mock.calls.some(([path]) => String(path).includes("/suspension")),
    ).toBe(false);
  });
});

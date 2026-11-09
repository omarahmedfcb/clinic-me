import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { PlatformConsole } from "./PlatformConsole.tsx";

/**
 * «لوحة المشغّل» — organised around the clinic's file since G1. The wall is the server's
 * (`platform-isolation.integration.spec.ts`). What this screen owes: a view-only list that never renders a confident
 * empty list out of a failed read; every action on the clinic's own page; a one-time password shown exactly once; a
 * reset offered only for somebody the server would accept; a rejected field rendered as a sentence naming it.
 */

const CLINIC = {
  tenantId: "11111111-1111-4111-8111-111111111111",
  name: "عيادة النيل",
  slug: "nile-family-clinic",
  country: "EG",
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
  accountStatus: "ACTIVE",
  renewalOn: "2027-01-31",
  renewalInDays: 120,
  renewalDue: false,
  whatsappEnabled: false,
  maxBranches: 1,
};

const ROW = {
  tenantId: CLINIC.tenantId,
  name: CLINIC.name,
  status: "ACTIVE",
  subscription: { state: "RUNNING", startsOn: "2026-02-01", endsOn: "2027-01-31" },
  size: { package: 1, maxDoctors: 3, activeDoctors: 3 },
  lastActivity: CLINIC.lastActivity,
  whatsappEnabled: false,
  whatsappConnected: false,
  activeBranches: 1,
  specialties: [],
  city: "Giza",
  accountOwner: null,
};

const FILE = {
  tenantId: CLINIC.tenantId, salesOwnerUserId: null, salesOwnerName: null, agreedPlan: null, agreedMonthlyMinor: null,
  accountStatus: "ACTIVE", trialEndsOn: null, subscriptionStartsOn: "2026-02-01", renewalOn: "2027-01-31",
  maxDoctors: 3, package: 1, multiBranchAddon: false, city: "Giza", storageCapMb: null, aiScribeHoursCap: null,
  notes: null, contacts: [], contracts: [],
};

const OPERATOR = {
  userId: "bbbb1111-1111-4111-8111-111111111111",
  fullName: "مشغّل المنصة",
  phoneE164: "+201000000000",
  platformRole: "OWNER",
  status: "ACTIVE",
  totpEnrolled: true,
  createdAt: "2026-01-01T00:00:00.000Z",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** The reads every page makes, answered as the server would; `handler` answers the rest. */
function standard(url: string, init: RequestInit | undefined, list: unknown, reports: () => unknown[]): Response | null {
  if (init?.method !== undefined && init.method !== "GET") return null;
  if (url.endsWith("/platform/subscription-pass")) return json({ reports: reports() });
  if (url.includes("/platform/clinic-list")) return list === "fail" ? json({ code: "INTERNAL", params: {} }, 500) : json(list);
  if (url.endsWith("/file")) return json(FILE);
  if (url.endsWith("/doctor-limit")) return json({ maxDoctors: 3, activeDoctors: 3, package: 1, history: [] });
  if (url.endsWith("/branch-limit")) return json({ maxBranches: 1, activeBranches: 1, grace: null, branches: [], history: [] });
  if (url.endsWith("/platform/messages")) return json({ messages: [] });
  if (url.endsWith("/platform/branch-requests")) return json({ requests: [] });
  if (url.endsWith("/platform/branch-limit-graces")) return json({ graces: [] });
  return null;
}

/**
 * Signs the operator in through **both** steps, then hands control to the caller's handler.
 *
 * The password step answers `pendingToken`, never `accessToken`: that field name is the contract that the password
 * alone opens nothing, and a harness that faked an access token here would let a regression to one-step sign-in pass.
 */
function renderConsole(
  handler: (path: string, init?: RequestInit) => Promise<Response>,
  options: { totpEnrolled?: boolean; role?: string; totpRequired?: boolean; list?: unknown; reports?: () => unknown[] } = {},
) {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    const url = String(path);
    if (url.endsWith("/platform/login")) {
      if (options.totpRequired === false) {
        return json({ accessToken: "operator-token", fullName: "مشغّل المنصة", totpEnrolled: false, totpRequired: false });
      }
      return json({ pendingToken: "pending-token", fullName: "مشغّل المنصة", totpEnrolled: options.totpEnrolled ?? true, totpRequired: true });
    }
    if (url.endsWith("/platform/totp/enrol")) {
      return json({ secretBase32: "JBSWY3DPEHPK3PXP", otpauthUri: "otpauth://totp/clinic-os%3A%2B20?secret=JBSWY3DPEHPK3PXP" });
    }
    if (url.endsWith("/platform/totp/verify") || url.endsWith("/platform/totp/confirm")) {
      return json({ accessToken: "operator-token", fullName: "مشغّل المنصة" });
    }
    if (url.endsWith("/platform/me")) {
      return json({ userId: OPERATOR.userId, fullName: OPERATOR.fullName, platformRole: options.role ?? "OWNER" });
    }
    if (url.endsWith("/platform/operators")) return json({ operators: [OPERATOR] });
    return standard(url, init, options.list ?? { count: 1, clinics: [ROW] }, options.reports ?? (() => [])) ?? handler(url, init);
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

  fireEvent.change(await screen.findByTestId("operator-totp"), { target: { value: "123456" } });
  fireEvent.click(screen.getByTestId("operator-verify"));
}

async function openTheFile(): Promise<void> {
  fireEvent.click(await screen.findByTestId(`open-file-${CLINIC.tenantId}`));
  await screen.findByTestId("file-actions");
}

const fillNewClinic = (over: Record<string, string> = {}): void => {
  const values: Record<string, string> = {
    "clinic-name": "عيادة جديدة",
    "clinic-slug": "new-clinic",
    "clinic-address": "شارع",
    "clinic-phone": "01000000001",
    "admin-name": "مديرة",
    "admin-phone": "01000000002",
    ...over,
  };
  for (const [id, value] of Object.entries(values)) {
    fireEvent.change(screen.getByTestId(id), { target: { value } });
  }
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/platform");
});

describe("the platform console", () => {
  test("it asks the operator to sign in before anything else", async () => {
    renderConsole(async () => json({ clinics: [] }));
    expect(await screen.findByTestId("platform-login")).toBeTruthy();
    expect(screen.queryByTestId("clinic-list")).toBeNull();
  });

  /** **The password alone opens nothing**: after a correct password the console shows the code field, not the list. */
  test("a correct password leads to the second factor, not to the console", async () => {
    renderConsole(async () => json({ clinics: [CLINIC] }));
    fireEvent.change(await screen.findByTestId("operator-identifier"), { target: { value: "+201000000000" } });
    fireEvent.change(screen.getByTestId("operator-password"), { target: { value: "x" } });
    fireEvent.click(screen.getByTestId("operator-sign-in"));

    expect(await screen.findByTestId("operator-second-factor")).toBeTruthy();
    expect(screen.queryByTestId("clinic-list")).toBeNull();
  });

  test("an operator with no authenticator is shown a secret to enrol first", async () => {
    renderConsole(async () => json({ clinics: [CLINIC] }), { totpEnrolled: false });
    fireEvent.change(await screen.findByTestId("operator-identifier"), { target: { value: "+201000000000" } });
    fireEvent.change(screen.getByTestId("operator-password"), { target: { value: "x" } });
    fireEvent.click(screen.getByTestId("operator-sign-in"));

    expect((await screen.findByTestId("totp-secret")).textContent).toBe("JBSWY3DPEHPK3PXP");
    const qr = screen.getByTestId("totp-qr");
    expect(qr.querySelector("svg")).not.toBeNull();
    expect(qr.innerHTML.includes("<image")).toBe(false);
  });

  /** `OPERATOR_TOTP=off`: the server decides, and the console honours the answer rather than prompting for a code. */
  test("when the server says the second factor is off, the password alone opens the console", async () => {
    renderConsole(async () => json({ clinics: [CLINIC] }), { totpRequired: false });
    fireEvent.change(await screen.findByTestId("operator-identifier"), { target: { value: "+201000000000" } });
    fireEvent.change(screen.getByTestId("operator-password"), { target: { value: "x" } });
    fireEvent.click(screen.getByTestId("operator-sign-in"));

    expect(await screen.findByTestId("clinic-list")).toBeTruthy();
    expect(screen.queryByTestId("operator-second-factor")).toBeNull();
  });

  /** G1: the list only views. Name, status, subscription, size, last activity, the count; no action on any row. */
  test("the list shows the clinic, its subscription and size, counted, and offers no action", async () => {
    renderConsole(async () => json({ clinics: [CLINIC] }));
    await signIn();

    const list = await screen.findByTestId("clinic-list");
    expect(list.textContent).toContain("عيادة النيل");
    expect(list.textContent).toContain("ساري");
    expect(list.textContent).toContain("الباقة 1");
    expect(screen.getByText("العيادات (1)")).toBeTruthy();
    expect(screen.queryByTestId(`suspend-${CLINIC.tenantId}`)).toBeNull();
    expect(screen.queryByTestId(`reset-${CLINIC.admins[0]?.userId ?? ""}`)).toBeNull();
  });

  test("a filter is sent to the server, and the name search with it", async () => {
    const fetchMock = renderConsole(async () => json({ clinics: [CLINIC] }));
    await signIn();
    await screen.findByTestId("clinic-list");

    fireEvent.change(screen.getByTestId("filter-subscription"), { target: { value: "ENDING" } });
    fireEvent.change(screen.getByTestId("list-search"), { target: { value: "النيل" } });
    await waitFor(() => {
      const last = fetchMock.mock.calls.map(([path]) => String(path)).filter((path) => path.includes("/platform/clinic-list")).at(-1) ?? "";
      expect(new URLSearchParams(last.split("?")[1])).toEqual(new URLSearchParams({ subscription: "ENDING", q: "النيل" }));
    });
  });

  test("a clinic ending within 14 days says so in the list", async () => {
    renderConsole(async () => json({ clinics: [CLINIC] }), { list: { count: 1, clinics: [{ ...ROW, subscription: { ...ROW.subscription, state: "ENDING" } }] } });
    await signIn();
    expect((await screen.findByTestId("clinic-list")).textContent).toContain("ينتهي خلال 14 يومًا");
  });

  test("a failed read says so, and never renders an empty list of clinics", async () => {
    renderConsole(async () => json({}), { list: "fail" });
    await signIn();
    expect(await screen.findByTestId("list-failed")).toBeTruthy();
    expect(screen.queryByTestId("clinic-list")).toBeNull();
  });

  /** G1: the file is its own page, at its own address, and the browser's way back returns to the list. */
  test("a clinic opens its file at its own address, and back returns to the list", async () => {
    renderConsole(async () => json({ clinics: [CLINIC] }));
    await signIn();
    await openTheFile();

    expect(window.location.pathname).toBe(`/platform/clinics/${CLINIC.tenantId}`);
    expect(screen.getByTestId("file-title").textContent).toBe("عيادة النيل");
    expect((await screen.findByTestId("clinic-commercial")).textContent).toContain("3 طبيب نشط من 3 مسموح");
    expect(screen.queryByTestId("clinic-list")).toBeNull();

    fireEvent.click(screen.getByTestId("file-back"));
    expect(await screen.findByTestId("clinic-list")).toBeTruthy();
    expect(window.location.pathname).toBe("/platform");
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
    fillNewClinic({ "clinic-name": "عيادة الرياض", "clinic-slug": "riyadh-clinic", "clinic-phone": "0500000001", "admin-phone": "0500000002" });
    fireEvent.click(screen.getByTestId("create-clinic"));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([path, init]) => String(path).endsWith("/platform/clinics") && (init as RequestInit | undefined)?.method === "POST");
      expect(call).toBeDefined();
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
    fillNewClinic();
    fireEvent.click(screen.getByTestId("create-clinic"));

    expect((await screen.findByTestId("issued-password")).textContent).toBe("Temp1234abcd");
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
    fillNewClinic({ "clinic-slug": "nile-family-clinic" });
    fireEvent.click(screen.getByTestId("create-clinic"));

    expect((await screen.findByTestId("platform-refusal")).textContent).toContain("nile-family-clinic");
  });

  /** **The founder's 2026-09-15 report**: a DTO rejection names the field in Arabic, never as a system error. */
  test("a rejected field is named in Arabic, never rendered as a system error", async () => {
    renderConsole(async (path, init) => {
      if (init?.method === "POST" && path.endsWith("/platform/clinics")) {
        return json({ code: "INVALID_FIELD", params: { field: "slug" }, message: ["slug must match …"] }, 400);
      }
      return json({ clinics: [CLINIC] });
    });
    await signIn();

    fireEvent.click(await screen.findByTestId("new-clinic"));
    fillNewClinic({ "clinic-slug": "some-clinic" });
    fireEvent.click(screen.getByTestId("create-clinic"));

    const refusal = await screen.findByTestId("platform-refusal");
    expect(refusal.textContent).toContain("الاسم المختصر");
    expect(refusal.textContent).not.toContain("slug");
    expect(refusal.textContent).not.toContain("حدث خطأ في النظام");
  });

  /** The other half: the form says the rule before a round trip, and refuses to send. */
  test("a short name with a space is refused on the screen, before the request", async () => {
    const fetchMock = renderConsole(async () => json({ clinics: [CLINIC] }));
    await signIn();

    fireEvent.click(await screen.findByTestId("new-clinic"));
    fillNewClinic({ "clinic-slug": "nile clinic" });

    expect(screen.getByTestId("create-clinic").hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByTestId("create-clinic"));
    expect(fetchMock.mock.calls.some(([path, init]) => String(path).endsWith("/platform/clinics") && (init as RequestInit | undefined)?.method === "POST")).toBe(false);
  });

  describe("on the clinic's file", () => {
    /** **A reset is offered only for an admin the server would accept.** */
    test("there is a reset button for the admin and none for anybody else", async () => {
      renderConsole(async () => json({ clinics: [CLINIC] }));
      await signIn();
      await openTheFile();

      expect(screen.getByTestId(`reset-${CLINIC.admins[0]?.userId ?? ""}`)).toBeTruthy();
      // One admin on the fixture, so exactly one button — a doctor is not in `admins` at all.
      expect(screen.getAllByText(/كلمة مرور مؤقتة للمدير/)).toHaveLength(1);
    });

    test("suspending asks for a reason and sends it", async () => {
      vi.spyOn(window, "prompt").mockReturnValue("لم تُسدَّد الاشتراكات");
      const fetchMock = renderConsole(async (path, init) => {
        if (init?.method === "POST" && path.includes("/suspension")) return json({ status: "SUSPENDED" });
        return json({ clinics: [CLINIC] });
      });
      await signIn();
      await openTheFile();

      fireEvent.click(screen.getByTestId(`suspend-${CLINIC.tenantId}`));
      await waitFor(() => {
        const call = fetchMock.mock.calls.find(([path, init]) => String(path).includes("/suspension") && (init as RequestInit | undefined)?.method === "POST");
        expect(call).toBeDefined();
        expect(JSON.parse((call as [string, RequestInit])[1].body as string)).toMatchObject({ suspended: true, reason: "لم تُسدَّد الاشتراكات" });
      });
    });

    test("a cancelled reason sends nothing at all", async () => {
      vi.spyOn(window, "prompt").mockReturnValue(null);
      const fetchMock = renderConsole(async () => json({ clinics: [CLINIC] }));
      await signIn();
      await openTheFile();

      fireEvent.click(screen.getByTestId(`suspend-${CLINIC.tenantId}`));
      await waitFor(() => expect(screen.getByTestId("file-actions")).toBeTruthy());
      expect(fetchMock.mock.calls.some(([path, init]) => String(path).includes("/suspension") && (init as RequestInit | undefined)?.method === "POST")).toBe(false);
    });

    test("raising the allowed doctors needs a reason and sends both", async () => {
      const fetchMock = renderConsole(async (path, init) => {
        if (init?.method === "POST" && path.endsWith("/doctor-limit")) return json({ maxDoctors: 5, previousLimit: 3, package: 2 });
        return json({ clinics: [CLINIC] });
      });
      await signIn();
      await openTheFile();

      fireEvent.change(await screen.findByTestId("doctor-limit-input"), { target: { value: "5" } });
      expect(screen.getByTestId("doctor-limit-save").hasAttribute("disabled")).toBe(true);
      fireEvent.change(screen.getByTestId("doctor-limit-reason"), { target: { value: "الباقة الثانية" } });
      fireEvent.click(screen.getByTestId("doctor-limit-save"));
      await waitFor(() => {
        const call = fetchMock.mock.calls.find(([path, init]) => String(path).endsWith("/doctor-limit") && (init as RequestInit | undefined)?.method === "POST");
        expect(JSON.parse((call as [string, RequestInit])[1].body as string)).toEqual({ maxDoctors: 5, reason: "الباقة الثانية" });
      });
    });

    test("messages on the file go to this clinic only: no picker, and no way to reach every clinic", async () => {
      renderConsole(async () => json({ clinics: [CLINIC] }));
      await signIn();
      await openTheFile();

      expect((await screen.findByTestId("message-fixed-target")).textContent).toContain("عيادة النيل");
      expect(screen.queryByTestId("clinic-picker")).toBeNull();
    });
  });

  test("each inbox panel's failure is its own: the doctor requests never borrow the branch limits' sentence", async () => {
    renderConsole(async (path) => (path.endsWith("/platform/doctor-limit-requests") ? json({}, 500) : json({ clinics: [CLINIC] })));
    await signIn();
    fireEvent.click(await screen.findByTestId("tab-inbox"));
    const failed = (await screen.findByTestId("doctor-queue-failed")).textContent ?? "";
    expect(failed).toMatch(/الأطباء|doctors/);
    expect(failed).not.toMatch(/الفروع|Branch limits/);
  });

  /** G1: the cross-clinic queues are the operator's inbox, each row opening the clinic's file. */
  test("the inbox lists a request for more doctors, and its clinic opens the file", async () => {
    renderConsole(async (path) => {
      if (path.endsWith("/platform/doctor-limit-requests")) {
        return json({ requests: [{ id: "r1", tenantId: CLINIC.tenantId, clinicName: CLINIC.name, status: "PENDING", requestedLimit: 5, currentLimit: 3, activeDoctors: 3, note: null, requestedByName: "منى", createdAt: "2026-11-04T08:00:00.000Z", decisionReason: null }] });
      }
      return json({ clinics: [CLINIC] });
    });
    await signIn();
    fireEvent.click(await screen.findByTestId("tab-inbox"));

    expect((await screen.findByTestId("doctor-request-r1")).textContent).toContain("3 → 5");
    fireEvent.click(screen.getByTestId(`open-file-${CLINIC.tenantId}`));
    expect(await screen.findByTestId("file-actions")).toBeTruthy();
  });

  /** Ruled 2026-11-04: a report awaiting confirmation is visible on every page — a badge on the inbox and a bar — until confirmed. */
  test("an unconfirmed pass report shows a badge and a bar everywhere, and both go once it is confirmed", async () => {
    let confirmedAt: string | null = null;
    const fetchMock = renderConsole(async (path, init) => {
      if (init?.method === "POST" && path.includes("/platform/subscription-pass/")) {
        confirmedAt = "2026-11-04T12:00:00.000Z";
        return json({ confirmed: true });
      }
      return json({ clinics: [CLINIC] });
    }, { reports: () => [{ deployedCommit: "abc123def4567", reportedAt: "2026-11-04T10:00:00.000Z", report: { wouldSuspend: [] }, confirmedAt, confirmedByName: null, confirmedVia: null }] });
    await signIn();

    expect((await screen.findByTestId("inbox-badge")).textContent).toBe("1");
    expect(screen.getByTestId("pass-waiting-bar")).toBeTruthy();
    await openTheFile();
    expect(screen.getByTestId("pass-waiting-bar")).toBeTruthy();

    fireEvent.click(screen.getByTestId("pass-waiting-open"));
    fireEvent.click(await screen.findByTestId("pass-confirm-abc123def4567"));
    await waitFor(() => expect(screen.queryByTestId("pass-waiting-bar")).toBeNull());
    expect(screen.queryByTestId("inbox-badge")).toBeNull();
    expect(fetchMock.mock.calls.some(([path, init]) => String(path).includes("/subscription-pass/abc123def4567/confirm") && (init as RequestInit | undefined)?.method === "POST")).toBe(true);
  });

  /** Ruled 2026-11-08: a clinic thread in state NEW counts on the badge and the bar too, until it is answered. */
  test("a clinic thread needing a reply counts on the badge and the bar, and leaves both once answered", async () => {
    let answered = false;
    const thread = { id: "t1", tenantId: CLINIC.tenantId, clinicName: CLINIC.name, state: "NEW", startedBy: "CLINIC", messages: 1, lastMessageAt: "2026-11-07T09:00:00Z", lastBody: "Please renew.", answeredByName: null, createdAt: "2026-11-07T09:00:00Z" };
    renderConsole(async (path, init) => {
      if (path.includes("/platform/team-threads?state=NEW")) return json({ threads: answered ? [] : [thread] });
      if (path.endsWith("/t1/messages") && init?.method === "POST") {
        answered = true;
        return json({ id: "x1" }, 201);
      }
      if (path.endsWith("/t1/messages")) return json({ messages: [] });
      if (path.endsWith("/t1/files")) return json({ attachments: [] });
      return json({ clinics: [CLINIC] });
    });
    await signIn();
    expect((await screen.findByTestId("inbox-badge")).textContent).toBe("1");
    expect(screen.getByTestId("bar-new-threads").textContent).toContain("1");
    expect(screen.queryByTestId("bar-pass-reports")).toBeNull();

    fireEvent.click(screen.getByTestId("tab-inbox"));
    fireEvent.click(await screen.findByTestId("team-inbox-t1"));
    fireEvent.change(await screen.findByTestId("team-reply-body"), { target: { value: "Renewed." } });
    fireEvent.click(screen.getByTestId("team-reply-send"));
    await waitFor(() => expect(screen.queryByTestId("inbox-badge")).toBeNull());
    expect(screen.queryByTestId("pass-waiting-bar")).toBeNull();
  });

  /** Ruled 2026-11-08: an expired session returns to sign-in with one line, and no panel shows a failure for it. */
  test("an expired session returns the operator to sign-in, saying so, with no panel's failure line", async () => {
    renderConsole(async () => json({ clinics: [CLINIC] }));
    await signIn();
    await screen.findByTestId("clinic-list");
    vi.stubGlobal("fetch", vi.fn(async () => json({ statusCode: 401, message: "Platform token is invalid." }, 401)));
    fireEvent.click(screen.getByTestId("tab-inbox"));
    expect(await screen.findByTestId("operator-session-ended")).toBeTruthy();
    expect(screen.getByTestId("platform-login")).toBeTruthy();
    expect(screen.queryByTestId("team-inbox-failed")).toBeNull();
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
  });

  test("a wrong password on a signed-in write is a refusal, never the end of the session", async () => {
    renderConsole(async (path, init) => (init?.method === "POST" && path.includes("/recovery-codes/regenerate") ? json({ code: "INVALID_CREDENTIALS", params: {} }, 401) : json({ clinics: [CLINIC] })));
    await signIn();
    await screen.findByTestId("clinic-list");
    const { regenerateRecoveryCodes } = await import("./platform-api.ts");
    await regenerateRecoveryCodes("wrong", "000000");
    expect(screen.queryByTestId("operator-session-ended")).toBeNull();
    expect(screen.getByTestId("platform-console")).toBeTruthy();
  });

  test("with nothing awaiting confirmation there is no badge and no bar", async () => {
    renderConsole(async () => json({ clinics: [CLINIC] }));
    await signIn();
    await screen.findByTestId("clinic-list");
    expect(screen.queryByTestId("inbox-badge")).toBeNull();
    expect(screen.queryByTestId("pass-waiting-bar")).toBeNull();
  });

  /** 2a — the console shows the OWNER's controls only to an OWNER. */
  describe("the operators tab", () => {
    test("an OWNER can seat somebody", async () => {
      renderConsole(async () => json({ clinics: [CLINIC] }), { role: "OWNER" });
      await signIn();
      fireEvent.click(await screen.findByTestId("tab-operators"));

      expect(await screen.findByTestId("seat-operator")).toBeTruthy();
      expect((await screen.findByTestId("operator-list")).textContent).toContain("مشغّل المنصة");
    });

    test("a SUPPORT operator is offered no seating control at all", async () => {
      // Not a disabled button: a control that is always refused teaches somebody to click it and read a refusal.
      renderConsole(async () => json({ clinics: [CLINIC] }), { role: "SUPPORT" });
      await signIn();
      fireEvent.click(await screen.findByTestId("tab-operators"));

      await screen.findByTestId("operator-list");
      expect(screen.queryByTestId("seat-operator")).toBeNull();
      expect(screen.queryByTestId(`reset-totp-${OPERATOR.userId}`)).toBeNull();
    });
  });
});

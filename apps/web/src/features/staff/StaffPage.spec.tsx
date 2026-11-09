import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { StaffPage } from "./StaffPage.tsx";

/**
 * «المستخدمون» — Phase 5 PR 10.
 *
 * The screen's own rules, and the one that matters most: **the temporary password is shown once**,
 * in a dialog, and nothing on this screen can produce it again. The server guarantees that half
 * (`staff-accounts.integration.spec.ts`); this is about the screen not implying otherwise.
 */

const ME: CurrentUser = {
  user: { id: "u1", fullName: "أمينة", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1",
  tenantId: "t1",
  currency: "EGP",
  role: "ADMIN",
  memberships: [],
  permissions: { "users.manage": "full" },
};

const RECEPTIONIST = {
  membershipId: "m2",
  userId: "u2",
  fullName: "منى سعيد",
  phoneE164: "+201111111111",
  role: "RECEPTIONIST",
  status: "ACTIVE",
  lastLoginAt: "2026-09-10T08:00:00.000Z",
  mustChangePassword: false,
  canResetPassword: true,
  doctorId: null,
  hasPhoto: false,
  isHumanSupport: false,
};

const DOCTOR = {
  membershipId: "m3",
  userId: "u3",
  fullName: "د. هشام",
  phoneE164: "+201222222222",
  role: "DOCTOR",
  status: "ACTIVE",
  lastLoginAt: null,
  mustChangePassword: false,
  canResetPassword: true,
  doctorId: "d1",
  hasPhoto: false,
  isHumanSupport: false,
};

const BOT = { ...RECEPTIONIST, membershipId: "m8", userId: "u8", fullName: "WhatsApp bot", phoneE164: "+99900000000001", role: "AI_AGENT", canResetPassword: false };

const DOCTOR_RECORD = {
  id: "d1", membershipId: "m3", fullName: "د. هشام", title: "د.", specialty: "جلدية", specialties: [], licenseNumber: "L1", licenseExpiry: null, roomNumber: null,
  printedName: null, hasPhoto: false, printedNameEn: null, profileLinesAr: [], profileLinesEn: [], syndicateNumber: null, mayAdjustPrices: false,
  priceAdjustmentCapPercent: null, priceAdjustmentCapMinor: null, collectsPayments: false, hasSignature: false, hasStamp: false, isActive: true, futureAppointmentCount: 0,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function renderPage(handler: (path: string, init?: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn(handler);
  vi.stubGlobal("fetch", fetchMock);
  render(
    <LocaleProvider>
      <SessionProvider initialToken="token" initialMe={ME} onSignedOut={() => {}}>
        <StaffPage />
      </SessionProvider>
    </LocaleProvider>,
  );
  return { fetchMock };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the staff list", () => {
  test("shows who has an account, with the facts the ruling names", async () => {
    renderPage(async () => json([RECEPTIONIST, DOCTOR]));
    await screen.findByTestId("staff-page");
    expect(screen.getByText("منى سعيد")).toBeTruthy();
    expect(screen.getByText("+201111111111")).toBeTruthy();
    // Never signed in is a fact, and reads as one rather than as a blank cell.
    expect(screen.getByTestId("staff-page").textContent).toContain("لم يدخل بعد");
  });

  describe("human support on WhatsApp", () => {
    const SECOND = { ...RECEPTIONIST, membershipId: "m4", userId: "u4", fullName: "ياسمين الشربيني", phoneE164: "+201333333333" };

    test("marks the chosen receptionist and offers the others as a choice", async () => {
      renderPage(async () => json([{ ...RECEPTIONIST, isHumanSupport: true }, SECOND, DOCTOR]));
      await screen.findByTestId("staff-page");

      expect(screen.getByTestId("human-support-m2")).toBeTruthy();
      expect(screen.queryByTestId("set-human-support-m2")).toBeNull();
      expect(screen.getByTestId("set-human-support-m4")).toBeTruthy();
      // Only a receptionist can be human support: a doctor's row has no such button.
      expect(screen.queryByTestId("set-human-support-m3")).toBeNull();
      expect(screen.queryByTestId("human-support-missing")).toBeNull();
    });

    test("choosing one sends the choice and reloads the list", async () => {
      let chosen = false;
      const { fetchMock } = renderPage(async (path, init) => {
        if (String(path) === "/api/staff/human-support" && init?.method === "PUT") {
          chosen = true;
          return json({ ...SECOND, isHumanSupport: true });
        }
        return json(chosen ? [RECEPTIONIST, { ...SECOND, isHumanSupport: true }] : [{ ...RECEPTIONIST, isHumanSupport: true }, SECOND]);
      });
      await screen.findByTestId("staff-page");

      fireEvent.click(screen.getByTestId("set-human-support-m4"));
      await waitFor(() => expect(screen.getByTestId("human-support-m4")).toBeTruthy());

      const put = fetchMock.mock.calls.find(([path]) => String(path) === "/api/staff/human-support");
      expect(JSON.parse(String((put?.[1] as RequestInit).body))).toEqual({ membershipId: "m4" });
      expect(screen.queryByTestId("human-support-m2")).toBeNull();
    });

    test("warns when nobody is set, so a patient asking for a person would be told it is unavailable", async () => {
      renderPage(async () => json([RECEPTIONIST, SECOND, DOCTOR]));
      await screen.findByTestId("staff-page");
      expect(screen.getByTestId("human-support-missing")).toBeTruthy();
    });

    test("a refusal from the server is shown, not swallowed", async () => {
      renderPage(async (path, init) =>
        String(path) === "/api/staff/human-support" && init?.method === "PUT"
          ? json({ code: "NOT_A_RECEPTIONIST", params: { name: "ياسمين" } }, 422)
          : json([RECEPTIONIST, SECOND]),
      );
      await screen.findByTestId("staff-page");

      fireEvent.click(screen.getByTestId("set-human-support-m4"));
      expect((await screen.findByTestId("staff-failure")).textContent).toContain("موظف استقبال");
    });
  });

  test("G3: every row carries the same actions, a doctor's too; the bot's has no edit and no password reset", async () => {
    renderPage(async () => json([RECEPTIONIST, DOCTOR, BOT]));
    await screen.findByTestId("staff-page");
    for (const id of ["m2", "m3"]) {
      for (const action of ["edit", "reset", "status"]) expect(screen.getByTestId(`${action}-${id}`)).toBeTruthy();
    }
    expect(screen.queryByTestId("reset-m8")).toBeNull();
    expect(screen.queryByTestId("edit-m8")).toBeNull();
    expect(screen.getByTestId("status-m8")).toBeTruthy();
  });

  test("G3: a practising admin's row says so", async () => {
    renderPage(async () => json([{ ...RECEPTIONIST, role: "ADMIN", doctorId: "d2" }, DOCTOR]));
    await screen.findByTestId("staff-page");
    expect(screen.getByTestId("practises-m2")).toBeTruthy();
    expect(screen.queryByTestId("practises-m3")).toBeNull();
  });

  /**
   * **Two users, two photos; and initials for somebody who has none.**
   *
   * The founder's finding: one uploaded photo appeared on every account. The API was proven correct
   * first — only the one membership returned bytes and every other 404'd — so what this pins down is
   * the screen: each row resolves its own person, and nobody borrows a neighbour's face.
   */
  test("each row shows its own photo, and a user with none shows initials", async () => {
    const second = { ...RECEPTIONIST, membershipId: "m4", userId: "u4", fullName: "ياسمين الشربيني", hasPhoto: true };
    const withPhoto = { ...RECEPTIONIST, hasPhoto: true };

    const seen: string[] = [];
    renderPage(async (path) => {
      const url = String(path);
      const photo = /\/api\/staff\/([^/]+)\/photo$/.exec(url);
      if (photo !== null) {
        const membershipId = photo[1] as string;
        seen.push(membershipId);
        // Distinct bytes per person, so a shared object URL cannot pass for a correct one.
        return new Response(`photo-of-${membershipId}`, { status: 200, headers: { "content-type": "image/png" } });
      }
      return json([withPhoto, second, DOCTOR]);
    });
    await screen.findByTestId("staff-page");

    // Exactly the two who have one are asked for, and each is asked for its own.
    await waitFor(() => expect(seen.length).toBeGreaterThanOrEqual(2));
    expect(new Set(seen)).toEqual(new Set(["m2", "m4"]));
    expect(seen).not.toContain("m3");

    const images = screen.getAllByRole("img");
    expect(images).toHaveLength(2);
    // Two different sources: the bug was every avatar pointing at one blob.
    expect(new Set(images.map((image) => image.getAttribute("src"))).size).toBe(2);

    // And the doctor, who has none, draws initials rather than borrowing somebody's face.
    expect(screen.getAllByTestId("avatar-initials")).toHaveLength(1);
  });

  test("editing sends only what changed, as a PATCH", async () => {
    const { fetchMock } = renderPage(async (_path, init) => {
      if (init?.method === "PATCH") return json({ ...RECEPTIONIST, fullName: "منى سعيد علي" });
      return json([RECEPTIONIST, DOCTOR]);
    });
    await screen.findByTestId("staff-page");

    fireEvent.click(screen.getByTestId("edit-m2"));
    await waitFor(() => expect((screen.getByTestId("person-name") as HTMLInputElement).value).toBe("منى سعيد"));
    const name = screen.getByTestId("person-name");

    fireEvent.change(name, { target: { value: "منى سعيد علي" } });
    fireEvent.click(screen.getByTestId("person-save"));

    await waitFor(() => {
      const patch = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === "PATCH");
      expect(patch).toBeDefined();
      expect(String((patch as [string, RequestInit])[0])).toContain("/api/staff/m2");
      // The untouched phone and role are absent: only the field that changed is sent.
      expect(JSON.parse((patch as [string, RequestInit])[1].body as string)).toEqual({
        fullName: "منى سعيد علي",
      });
    });
  });

  /**
   * **The bug that demoted the owner of the pilot clinic**, 2026-09-13.
   *
   * `openEdit` read `member.role === "ADMIN" ? "ADMIN" : "RECEPTIONIST"`, so an OWNER row opened on
   * RECEPTIONIST — and the save sent the role because it differed. Editing his name or his photo
   * demoted him, and `audit_logs` recorded it under his own name.
   */
  test("editing an owner sends no role, and shows the role rather than offering it", async () => {
    const owner = { ...RECEPTIONIST, membershipId: "m9", userId: "u9", fullName: "أحمد الشناوي", role: "OWNER" };
    const { fetchMock } = renderPage(async (_path, init) => {
      if (init?.method === "PATCH") return json({ ...owner, fullName: "أحمد عبد الرحمن الشناوي" });
      return json([owner, DOCTOR]);
    });
    await screen.findByTestId("staff-page");

    fireEvent.click(screen.getByTestId("edit-m9"));
    // Shown, not offered: there is no select to default to the wrong value.
    expect(await screen.findByTestId("person-role-fixed")).toBeTruthy();
    expect(screen.queryByTestId("person-role")).toBeNull();

    fireEvent.change(screen.getByTestId("person-name"), { target: { value: "أحمد عبد الرحمن الشناوي" } });
    fireEvent.click(screen.getByTestId("person-save"));

    await waitFor(() => {
      const patch = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === "PATCH");
      expect(patch).toBeDefined();
      const body = JSON.parse((patch as [string, RequestInit])[1].body as string) as Record<string, unknown>;
      // The name, and nothing else. A `role` on this request is the demotion.
      expect(body).toEqual({ fullName: "أحمد عبد الرحمن الشناوي" });
    });
  });

  test("a duplicate phone is refused as a sentence, never as a code", async () => {
    renderPage(async (_path, init) => {
      if (init?.method === "PATCH") return json({ code: "DUPLICATE_PHONE", params: {} }, 409);
      return json([RECEPTIONIST, DOCTOR]);
    });
    await screen.findByTestId("staff-page");

    fireEvent.click(screen.getByTestId("edit-m2"));
    await waitFor(() => expect((screen.getByTestId("person-phone") as HTMLInputElement).value).toBe(RECEPTIONIST.phoneE164));
    fireEvent.change(screen.getByTestId("person-phone"), { target: { value: "+201222222222" } });
    fireEvent.click(screen.getByTestId("person-save"));

    const alert = await screen.findByTestId("person-error");
    expect(alert.textContent).not.toContain("DUPLICATE_PHONE");
    expect(alert.textContent?.length ?? 0).toBeGreaterThan(5);
  });

  test("suspending says suspend, never delete", async () => {
    const { fetchMock } = renderPage(async (path, init) => {
      if (init?.method === "POST" && path.includes("/status")) {
        return json({ ...RECEPTIONIST, status: "SUSPENDED" });
      }
      return json([RECEPTIONIST, DOCTOR]);
    });
    await screen.findByTestId("status-m2");
    fireEvent.click(screen.getByTestId("status-m2"));

    await waitFor(() => {
      const post = fetchMock.mock.calls.find(
        ([path, init]) => String(path).includes("/status") && (init as RequestInit | undefined)?.method === "POST",
      );
      expect(post).toBeDefined();
      const body = JSON.parse((post as [string, RequestInit])[1].body as string) as Record<string, unknown>;
      expect(body).toEqual({ status: "SUSPENDED" });
    });
    // There is no delete anywhere on this screen, which is the ruling rather than an omission.
    expect(screen.getByTestId("staff-page").textContent).not.toContain("حذف");
  });

  test("a reset shows the temporary password once, and says so", async () => {
    renderPage(async (path, init) => {
      if (init?.method === "POST" && path.includes("/password")) {
        return json({ temporaryPassword: "Kd7mRq2xTb9P" });
      }
      return json([RECEPTIONIST, DOCTOR]);
    });
    fireEvent.click(await screen.findByTestId("reset-m2"));

    const shown = await screen.findByTestId("shown-password");
    expect(shown.textContent).toBe("Kd7mRq2xTb9P");
    // The copy has to say it cannot be shown again, or an admin will close the dialog expecting to
    // find it later — which is the one thing this design makes impossible.
    expect(screen.getByText(/مرة واحدة فقط|Shown once/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("dismiss-password"));
    await waitFor(() => expect(screen.queryByTestId("shown-password")).toBeNull());
  });

  test("creating a user sends the three fields and shows the password once", async () => {
    const { fetchMock } = renderPage(async (path, init) => {
      if (init?.method === "POST" && String(path).endsWith("/api/staff")) {
        return json({ member: { ...RECEPTIONIST, fullName: "سارة" }, temporaryPassword: "Ab3dEf6hJk9m" }, 201);
      }
      return json([RECEPTIONIST]);
    });
    fireEvent.click(await screen.findByTestId("create-staff"));

    fireEvent.change(screen.getByTestId("staff-name"), { target: { value: "سارة" } });
    fireEvent.change(screen.getByTestId("staff-phone"), { target: { value: "01001234567" } });
    fireEvent.change(screen.getByTestId("staff-role"), { target: { value: "ADMIN" } });
    fireEvent.click(screen.getByTestId("create-staff-save"));

    await waitFor(() => {
      const post = fetchMock.mock.calls.find(
        ([path, init]) => String(path).endsWith("/api/staff") && (init as RequestInit | undefined)?.method === "POST",
      );
      expect(post).toBeDefined();
      const body = JSON.parse((post as [string, RequestInit])[1].body as string) as Record<string, unknown>;
      expect(body).toEqual({ fullName: "سارة", phone: "01001234567", role: "ADMIN" });
    });
    expect((await screen.findByTestId("shown-password")).textContent).toBe("Ab3dEf6hJk9m");
  });

  test("a refusal is rendered as a sentence, never as a code", async () => {
    renderPage(async (path, init) => {
      if (init?.method === "POST" && String(path).endsWith("/api/staff")) {
        return json({ code: "ALREADY_A_MEMBER", params: { name: "سارة" } }, 409);
      }
      return json([RECEPTIONIST]);
    });
    fireEvent.click(await screen.findByTestId("create-staff"));
    fireEvent.change(screen.getByTestId("staff-name"), { target: { value: "سارة" } });
    fireEvent.change(screen.getByTestId("staff-phone"), { target: { value: "01001234567" } });
    fireEvent.click(screen.getByTestId("create-staff-save"));

    const alert = await screen.findByTestId("staff-failure");
    expect(alert.textContent).not.toContain("ALREADY_A_MEMBER");
    expect(alert.textContent?.length ?? 0).toBeGreaterThan(10);
  });
});

describe("one screen per person (G3)", () => {
  const route = (patches: { url: string; body: unknown }[], refuse?: { url: string; code: string }) =>
    async (path: string, init?: RequestInit): Promise<Response> => {
      const url = String(path);
      if (init?.method === "PATCH") {
        patches.push({ url, body: JSON.parse(String(init.body)) });
        if (refuse !== undefined && url.includes(refuse.url)) return json({ code: refuse.code, params: {} }, 422);
        return json(url.includes("/doctors/") ? DOCTOR_RECORD : DOCTOR);
      }
      if (url === "/api/doctors/d1") return json(DOCTOR_RECORD);
      return json([RECEPTIONIST, DOCTOR]);
    };

  test("a doctor's name, phone and doctor fields are saved from the same screen, each to its own record", async () => {
    const patches: { url: string; body: unknown }[] = [];
    renderPage(route(patches));
    fireEvent.click(await screen.findByTestId("edit-m3"));
    await screen.findByTestId("doctor-fields");
    fireEvent.change(screen.getByTestId("person-name"), { target: { value: "د. هشام فؤاد" } });
    fireEvent.change(screen.getByTestId("person-phone"), { target: { value: "+201233333333" } });
    fireEvent.click(screen.getByTestId("doctor-collects-payments"));
    fireEvent.click(screen.getByTestId("person-save"));
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches).toEqual([
      { url: "/api/staff/m3", body: { fullName: "د. هشام فؤاد", phone: "+201233333333" } },
      { url: "/api/doctors/d1", body: { collectsPayments: true } },
    ]);
  });

  test("a doctor's role may become admin, never reception", async () => {
    renderPage(route([]));
    fireEvent.click(await screen.findByTestId("edit-m3"));
    const select = (await screen.findByTestId("person-role")) as HTMLSelectElement;
    expect([...select.options].map((option) => option.value)).toEqual(["DOCTOR", "ADMIN"]);
  });

  test("a refused doctor field is a sentence, never 'PATCH /doctors -> 422'", async () => {
    renderPage(route([], { url: "/doctors/", code: "DOCTOR_LIMIT_REACHED" }));
    fireEvent.click(await screen.findByTestId("edit-m3"));
    await screen.findByTestId("doctor-fields");
    fireEvent.click(screen.getByTestId("doctor-collects-payments"));
    fireEvent.click(screen.getByTestId("person-save"));
    const alert = await screen.findByTestId("person-error");
    expect(alert.textContent).not.toContain("422");
    expect(alert.textContent).not.toContain("DOCTOR_LIMIT_REACHED");
  });

  test("a person who signs in elsewhere is refused with a sentence, and the screen stays open", async () => {
    renderPage(route([], { url: "/staff/", code: "PHONE_SHARED" }));
    fireEvent.click(await screen.findByTestId("edit-m3"));
    await screen.findByTestId("doctor-fields");
    fireEvent.change(screen.getByTestId("person-phone"), { target: { value: "+201233333333" } });
    fireEvent.click(screen.getByTestId("person-save"));
    const alert = await screen.findByTestId("person-error");
    expect(alert.textContent).not.toContain("PHONE_SHARED");
    expect(screen.getByTestId("person-phone")).toBeDefined();
  });

  test("an admin is given a doctor record only when it is ticked, and keeps the role", async () => {
    const admin = { ...RECEPTIONIST, role: "ADMIN" };
    const posts: unknown[] = [];
    renderPage(async (path, init) => {
      if (init?.method === "POST" && String(path) === "/api/doctors") {
        posts.push(JSON.parse(String(init.body)));
        return json({ ...DOCTOR_RECORD, id: "d2", membershipId: "m2" }, 201);
      }
      return json([admin, DOCTOR]);
    });
    fireEvent.click(await screen.findByTestId("edit-m2"));
    expect((await screen.findByTestId("person-practises") as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByTestId("person-practises"));
    fireEvent.change(screen.getByTestId("new-doctor-title"), { target: { value: "د." } });
    fireEvent.change(screen.getByTestId("new-doctor-specialty"), { target: { value: "باطنة" } });
    fireEvent.change(screen.getByTestId("new-doctor-license"), { target: { value: "L-9" } });
    fireEvent.click(screen.getByTestId("person-save"));
    await waitFor(() => expect(posts).toEqual([{ membershipId: "m2", title: "د.", specialty: "باطنة", licenseNumber: "L-9" }]));
  });

  test("reception is never offered a doctor record", async () => {
    renderPage(async () => json([RECEPTIONIST, DOCTOR]));
    fireEvent.click(await screen.findByTestId("edit-m2"));
    await screen.findByTestId("person-name");
    expect(screen.queryByTestId("person-practises")).toBeNull();
  });
});

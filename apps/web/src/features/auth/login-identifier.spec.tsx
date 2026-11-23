// The #317 incident (2026-11-23): the login field read «ب01115552001» as the owner's number, because every non-digit was deleted
// before sending. Only formatting is removed now; anything else goes as typed, and the server refuses it. A refusal never signs in.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { LoginPage } from "./LoginPage.tsx";
import { toE164 } from "./PhoneField.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the login identifier is sent as the number typed, or as typed", () => {
  test("formatting is removed and Arabic-Indic digits read as digits", () => {
    expect(toE164("+20", "0111 555-2001")).toBe("+201115552001");
    expect(toE164("+20", "(0111) 555.2001")).toBe("+201115552001");
    expect(toE164("+20", "٠١١١٥٥٥٢٠٠١")).toBe("+201115552001");
    expect(toE164("+20", "۰۱۱۱۵۵۵۲۰۰۱")).toBe("+201115552001");
    expect(toE164("+20", "+201115552001")).toBe("+201115552001");
  });

  test("a stray letter or symbol is never deleted into someone's number", () => {
    for (const typed of ["ب01115552001", "01115552001ب", "0111#5552001", "x01115552001", "+ب201115552001"]) {
      expect(toE164("+20", typed)).toBe(typed);
    }
  });

  test("the page sends the stray letter as typed, and a refusal leaves it on the login page", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ message: "Invalid credentials." }), { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    const onSignedIn = vi.fn();
    render(<LocaleProvider><LoginPage onSignedIn={onSignedIn} onMustChangePassword={() => {}} /></LocaleProvider>);
    fireEvent.change(screen.getByLabelText(/رقم الموبايل/), { target: { value: "ب01115552001" } });
    fireEvent.change(screen.getByLabelText(/كلمة المرور/), { target: { value: "dev-only-not-a-real-password" } });
    fireEvent.click(screen.getByRole("button", { name: "دخول" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const sent = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as { identifier: string };
    expect(sent.identifier).toBe("ب01115552001");
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(onSignedIn).not.toHaveBeenCalled();
  });
});

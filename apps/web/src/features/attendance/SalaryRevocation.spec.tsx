// ATTENDANCE-DESIGN §7: the owner's control on an admin's drawer reads the admin's current state and saves its change at once.
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SalaryRevocation } from "./SalaryRevocation.tsx";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
afterEach(cleanup);

test("an admin who pays is shown ticked; unticking revokes, and ticking again restores", async () => {
  const puts: unknown[] = [];
  const authFetch = vi.fn(async (_path: string, init?: RequestInit) => {
    if (init?.method === "PUT") { const body = JSON.parse(String(init.body)) as { revoked: boolean }; puts.push(body); return json(body); }
    return json([{ membershipId: "m-admin", fullName: "سارة", revoked: false }, { membershipId: "m-other", fullName: "هالة", revoked: true }]);
  });
  render(<LocaleProvider><ToastProvider><SalaryRevocation authFetch={authFetch} membershipId="m-admin" /></ToastProvider></LocaleProvider>);
  const box = (await screen.findByTestId("salary-grant-toggle")) as HTMLInputElement;
  expect(box.checked).toBe(true);
  fireEvent.click(box);
  await waitFor(() => expect(box.checked).toBe(false));
  fireEvent.click(box);
  await waitFor(() => expect(puts).toEqual([{ revoked: true }, { revoked: false }]));
  expect(authFetch.mock.calls.filter(([, init]) => init?.method === "PUT").map(([path]) => path)).toEqual(["/api/attendance/grants/salaries/m-admin", "/api/attendance/grants/salaries/m-admin"]);
});

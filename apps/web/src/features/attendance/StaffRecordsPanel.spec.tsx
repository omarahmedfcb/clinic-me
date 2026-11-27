// Ruled 2026-11-26: staff records are independent of users; «إضافة موظف» always makes a standalone record by name and WhatsApp number,
// even for someone who has an account, and the users list is never asked for.
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { StaffRecordsPanel } from "./StaffRecordsPanel.tsx";

const BRANCH = { branchId: "b1", name: "الفرع الرئيسي", latitude: null, longitude: null, radiusM: 100, mapLatitude: null, mapLongitude: null, weekDays: 6 as const, closedWeekdays: [] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let posted: Record<string, unknown>[] = [];

function show() {
  posted = [];
  const authFetch = vi.fn(async (path: string, init: RequestInit = {}) => {
    if (path === "/api/attendance/staff" && init.method === "POST") { posted.push(JSON.parse(String(init.body))); return json({ id: "s9" }, 201); }
    if (path === "/api/attendance/staff") return json([]);
    return json({});
  });
  // Rendered as an admin holding users.manage, whom the withdrawn picker used to serve; the extra prop must change nothing.
  const asUserManager = { canListUsers: true } as Record<string, unknown>;
  render(<LocaleProvider><ToastProvider><StaffRecordsPanel authFetch={authFetch} branches={[BRANCH]} {...asUserManager} /></ToastProvider></LocaleProvider>);
  return authFetch;
}
afterEach(cleanup);

test("«إضافة موظف» opens a standalone record, name and number, with no choice of an existing user", async () => {
  const authFetch = show();
  const add = await screen.findByTestId("staff-add");
  expect(add.textContent).toBe("إضافة موظف");
  fireEvent.click(add);
  await screen.findByTestId("staff-name");
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.queryByText("مستخدم في العيادة")).toBeNull();
  expect(authFetch.mock.calls.some(([path]) => path === "/api/memberships")).toBe(false);
});

test("the record is saved by name and number, and carries no membership", async () => {
  show();
  fireEvent.click(await screen.findByTestId("staff-add"));
  fireEvent.change(await screen.findByTestId("staff-name"), { target: { value: "ممرضة أمل" } });
  fireEvent.change(screen.getByTestId("staff-whatsapp"), { target: { value: "01001234567" } });
  fireEvent.click(screen.getByTestId("staff-save"));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0]).toMatchObject({ fullName: "ممرضة أمل", whatsapp: "01001234567" });
  expect(posted[0]).not.toHaveProperty("membershipId");
});

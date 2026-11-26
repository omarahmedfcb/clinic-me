// LOCAL-ARCHIVE-DESIGN §10.5: the admin's line on the patient page reads only the summary route, and offers nothing to open: no file
// name, no hash, no device key sent, and no call to the doctor's archive route.
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { formatDate, NUMERIC_DATE } from "../../i18n/time.ts";
import { ArchiveSummaryLine } from "./ArchiveSummaryLine.tsx";

afterEach(cleanup);

test("the admin sees one metadata line, and never reaches a file", async () => {
  const authFetch = vi.fn(async () => new Response(JSON.stringify({ count: 2, studies: [
    { category: "IMAGING", createdAt: "2026-11-25T08:00:00.000Z", deviceLabel: "Exam room 2" },
    { category: "LAB", createdAt: "2026-11-20T08:00:00.000Z", deviceLabel: "Radiology PC" },
  ] }), { status: 200, headers: { "content-type": "application/json" } }));
  render(<LocaleProvider><ArchiveSummaryLine authFetch={authFetch} patientId="p1" /></LocaleProvider>);
  const line = await screen.findByTestId("archive-summary-line");
  expect(line.textContent).toContain("مرفقات محفوظة على أجهزة: 2");
  expect(line.textContent).toContain(`أشعة · ${formatDate("2026-11-25T08:00:00.000Z", "ar", NUMERIC_DATE)} · Exam room 2`);
  expect(line.textContent).not.toMatch(/[٠-٩]/);
  expect(line.querySelector("button, a")).toBeNull();
  expect(authFetch.mock.calls.map((call) => (call as unknown[])[0])).toEqual(["/api/patients/p1/archive-summary"]);
  expect(JSON.stringify(authFetch.mock.calls)).not.toContain("x-archive-device");
});

test("a patient with no archived study shows no line", async () => {
  const authFetch = vi.fn(async () => new Response(JSON.stringify({ count: 0, studies: [] }), { status: 200, headers: { "content-type": "application/json" } }));
  const { container } = render(<LocaleProvider><ArchiveSummaryLine authFetch={authFetch} patientId="p1" /></LocaleProvider>);
  await vi.waitFor(() => expect(authFetch).toHaveBeenCalled());
  expect(container.textContent).toBe("");
});

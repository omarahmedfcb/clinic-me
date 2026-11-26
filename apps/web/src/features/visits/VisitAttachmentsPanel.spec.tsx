// LOCAL-ARCHIVE-DESIGN §12: in the patient's history a past visit lists its cloud and device attachments together, each with «استعراض»
// and no download-only button and no removal, and only that visit's device attachments.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { fakeComputer } from "../archive/fake-file-system.ts";
import { VisitAttachmentsPanel } from "./VisitAttachmentsPanel.tsx";
import type { VisitDetail } from "./visit-api.ts";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const entry = (id: string, visitId: string) => ({ id, visitId, category: "IMAGING", fileName: `${id}.zip`, folderName: "f", path: `NOMED Archive/x/f/${id}.zip`, mimeType: "application/zip",
  sizeBytes: 50_000_000, sha256: "a".repeat(64), createdAt: "2026-11-20T08:00:00.000Z", deviceLabel: "Radiology PC", onThisDevice: false, mine: true, removable: true });
const VISIT = { id: "v1", patientId: "p1", attachments: [{ id: "c1", fileName: "lab.pdf", mimeType: "application/pdf", sizeBytes: 2048, category: "LAB", description: null,
  createdAt: "2026-11-20T09:00:00.000Z", archivedAt: null }] } as unknown as VisitDetail;

beforeEach(() => { Object.defineProperty(URL, "createObjectURL", { value: () => "blob:fake", configurable: true }); Object.defineProperty(URL, "revokeObjectURL", { value: () => undefined, configurable: true }); });
afterEach(cleanup);

test("a past visit's attachments open with «استعراض»: cloud inline, device held elsewhere named; no download-only button, no removal", async () => {
  const authFetch = vi.fn(async (path: string) => path.endsWith("/content") ? new Response(new Blob(["%PDF"], { type: "application/pdf" }))
    : json({ thresholdBytes: 10 * 1024 * 1024, device: null, entries: [entry("e1", "v1"), entry("e2", "other-visit")] }));
  render(<LocaleProvider><VisitAttachmentsPanel authFetch={authFetch} visit={VISIT} fs={fakeComputer().fs} clinic={{ tenantId: "t1", name: "Clinic" }} /></LocaleProvider>);
  expect(await screen.findByTestId("view-e1")).toBeDefined();
  expect(screen.queryByTestId("view-e2")).toBeNull();
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["استعراض", "استعراض"]);
  fireEvent.click(screen.getByTestId("view-c1"));
  expect(await screen.findByTestId("viewer-pdf")).toBeDefined();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  fireEvent.click(await screen.findByTestId("view-e1"));
  expect((await screen.findByTestId("viewer-message")).textContent).toBe("هذا المرفق محفوظ على جهاز: Radiology PC. استعرضه من ذلك الجهاز.");
});

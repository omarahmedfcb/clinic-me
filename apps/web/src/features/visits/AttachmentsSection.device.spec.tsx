// LOCAL-ARCHIVE-DESIGN §12 on the visit's one attachments list, against the in-memory File System Access stand-in and a server that knows
// devices only by their key: the question above the cap, the first-time setup, tags, «استعراض», reconnection and removal.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { fakeComputer, type FakeDir, type FakeFile } from "../archive/fake-file-system.ts";
import { AttachmentsSection } from "./AttachmentsSection.tsx";
import { openSection } from "./open-section.ts";

const MB = 1024 * 1024;
const PATIENT = "22222222-2222-4222-8222-222222222222";
const CLINIC = { tenantId: "7b0c2f9e-1111-4111-8111-111111111111", name: "Nile Clinic" };
const KEY = "nomed.attendance-device";
const useBrowser = (n: number) => window.localStorage.setItem(KEY, String(n).repeat(43).slice(0, 43));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const sized = (bytes: number, name: string, type = "") => new File([new Uint8Array(bytes).map((_, i) => i & 0xff)], name, { type });

function fakeServer(thresholdBytes: number) {
  const devices = new Map<string, { id: string; label: string }>();
  const entries: Record<string, unknown>[] = [];
  const cloud: Record<string, unknown>[] = [];
  const calls: { method: string; path: string; body: unknown }[] = [];
  const authFetch = vi.fn(async (path: string, init: RequestInit = {}) => {
    const key = new Headers(init.headers).get("x-archive-device") ?? "";
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    calls.push({ method, path, body });
    const here = devices.get(key);
    if (path.includes("/clinical-summary")) return json({ patientId: PATIENT });
    const sent = init.body instanceof FormData ? (init.body.get("file") as File) : null;
    if (path === `/api/patients/${PATIENT}/attachments` && method === "POST") { cloud.push({ id: `c${cloud.length + 1}`, fileName: sent?.name ?? "lab.pdf", mimeType: sent?.type || "application/pdf", sizeBytes: 1000, category: "LAB", description: null, createdAt: "2026-11-25T08:00:00.000Z", archivedAt: null, removable: true }); return json(cloud.at(-1), 201); }
    if (path === `/api/patients/${PATIENT}/attachments`) return json(cloud);
    if (path.endsWith("/content")) return new Response(new Blob(["%PDF-1.4"], { type: "application/pdf" }), { status: 200 });
    if (path === "/api/archive/devices") { const made = here ?? { id: `d${devices.size + 1}`, label: String(body!["label"]) }; devices.set(key, made); return json(made, 201); }
    if (path === "/api/archive/reconnect") {
      const wanted = body!["entries"] as { id: string; sha256: string }[];
      const matched = entries.filter((e) => wanted.some((w) => w.id === e["id"] && w.sha256 === e["sha256"]));
      if (matched.length === 0) return json({ reconnected: 0, label: null });
      const [oldKey, device] = [...devices].find(([, d]) => d.id === matched[0]!["deviceId"])!;
      devices.delete(oldKey);
      devices.set(key, device);
      return json({ reconnected: matched.length, label: device.label });
    }
    if (path.startsWith("/api/archive-entries/") && path.endsWith("/remove")) { const at = entries.findIndex((e) => path.includes(String(e["id"]))); entries.splice(at, 1); return json({ id: "x" }); }
    if (path === `/api/patients/${PATIENT}/archive-entries` && method === "POST") {
      if (here === undefined) return json({ code: "NOT_FOUND", params: { resource: "archiveDevice" } }, 404);
      entries.push({ ...body, deviceId: here.id, createdAt: "2026-11-25T09:00:00.000Z", removable: true });
      return json({ id: body!["id"] }, 201);
    }
    if (path === `/api/patients/${PATIENT}/archive-entries`) {
      const label = (id: unknown) => [...devices.values()].find((d) => d.id === id)?.label ?? "";
      return json({ thresholdBytes, device: here ?? null, entries: entries.map((e) => ({ ...e, deviceLabel: label(e["deviceId"]), onThisDevice: here?.id === e["deviceId"], mine: true })) });
    }
    return json({});
  });
  return { authFetch, calls, entries, devices, cloud };
}

let server: ReturnType<typeof fakeServer>;
beforeEach(() => {
  window.localStorage.clear();
  useBrowser(1);
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:fake", configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => undefined, configurable: true });
  Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => undefined) }, configurable: true });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const show = (computer: ReturnType<typeof fakeComputer>) => render(
  <LocaleProvider><AttachmentsSection authFetch={server.authFetch} appointmentId="appt-1" visitId="visit-1" fs={computer.fs} clinic={CLINIC} /></LocaleProvider>);
const attach = async (file: File) => { await openSection("attachments"); fireEvent.change(await screen.findByTestId("attachment-file-input"), { target: { files: [file] } }); };
const records = () => server.calls.filter((c) => c.method === "POST" && c.path === `/api/patients/${PATIENT}/archive-entries`);
const uploads = () => server.calls.filter((c) => c.method === "POST" && c.path === `/api/patients/${PATIENT}/attachments`);
const dialog = () => screen.getByRole("dialog");
async function keepFirstTime(file: File, label = "Exam room 2") {
  await attach(file);
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "نعم" }));
  fireEvent.click(await screen.findByTestId("archive-choose-folder"));
  fireEvent.change(await screen.findByTestId("archive-device-name"), { target: { value: label } });
  fireEvent.click(screen.getByTestId("archive-save-device"));
  await waitFor(() => expect(records().length).toBeGreaterThan(0));
}

test("a file within the clinic's size uploads to the cloud with no question", async () => {
  server = fakeServer(10 * MB);
  show(fakeComputer());
  await openSection("attachments");
  await attach(sized(2000, "lab.pdf", "application/pdf"));
  await waitFor(() => expect(uploads()).toHaveLength(1));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a file above the size asks one yes-or-cancel question that names the size and the zip; cancel keeps nothing", async () => {
  server = fakeServer(10 * MB);
  const computer = fakeComputer();
  show(computer);
  await openSection("attachments");
  await waitFor(() => expect(server.calls.some((c) => c.path.endsWith("/archive-entries"))).toBe(true));
  await attach(sized(10 * MB + 1, "ct.zip"));
  const asked = await screen.findByRole("dialog");
  expect(asked.textContent).toContain("الملف أكبر من 10 ميجابايت ولا يُرفع للسحابة. هل تريد حفظه على هذا الكمبيوتر؟");
  expect(asked.textContent).toContain("zip");
  expect(within(asked).getAllByRole("button").map((b) => b.textContent).filter((text) => text !== "")).toEqual(expect.arrayContaining(["إلغاء", "نعم"]));
  fireEvent.click(within(asked).getByRole("button", { name: "إلغاء" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(computer.picks).toEqual([]);
  expect(records()).toHaveLength(0);
  expect(uploads()).toHaveLength(0);
});

test("yes, the first time on a device, asks the folder, the name and shows the limits once; the file joins the one list tagged «على هذا الجهاز»", async () => {
  server = fakeServer(MB);
  const computer = fakeComputer();
  show(computer);
  await attach(sized(MB + 10, "knee.zip"));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "نعم" }));
  expect(await screen.findByTestId("archive-limits")).toBeDefined();
  fireEvent.click(screen.getByTestId("archive-choose-folder"));
  fireEvent.change(await screen.findByTestId("archive-device-name"), { target: { value: "Exam room 2" } });
  fireEvent.click(screen.getByTestId("archive-save-device"));
  await waitFor(() => expect(records()).toHaveLength(1));
  expect(computer.picks).toEqual(["archive"]);
  expect(records()[0]!.body).toMatchObject({ fileName: "knee.zip", category: "LAB", visitId: "visit-1", path: expect.stringMatching(/^NOMED Archive\/Nile Clinic \(7b0c2f9e\)\/\d{4}-\d{2}-\d{2} [0-9a-f]{8}\/knee\.zip$/) });
  expect((await screen.findByTestId("attachment-device-tag")).textContent).toBe("على هذا الجهاز");

  await attach(sized(MB + 20, "second.zip"));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "نعم" }));
  await waitFor(() => expect(records()).toHaveLength(2));
  expect(computer.picks).toEqual(["archive"]);
  expect(screen.queryByTestId("archive-first-time")).toBeNull();
});

test("every step closes when it succeeds: the first time from the question through the limits, folder and name, then the question alone, each ending at the listed row with no dialog", async () => {
  server = fakeServer(MB);
  show(fakeComputer());
  await attach(sized(MB + 10, "first.zip"));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "نعم" }));
  await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
  expect(screen.getByRole("dialog").textContent).not.toContain("هل تريد حفظه");
  fireEvent.click(await screen.findByTestId("archive-choose-folder"));
  fireEvent.change(await screen.findByTestId("archive-device-name"), { target: { value: "Exam room 2" } });
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  fireEvent.click(screen.getByTestId("archive-save-device"));
  await screen.findByText("first.zip");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  await attach(sized(MB + 20, "second.zip"));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "نعم" }));
  await screen.findByText("second.zip");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("a save that fails keeps the dialog open and says why inside it", async () => {
  server = fakeServer(MB);
  show(fakeComputer());
  await keepFirstTime(sized(MB + 10, "first.zip"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const refuse = server.authFetch.getMockImplementation()!;
  server.authFetch.mockImplementation(async (path: string, init: RequestInit = {}) =>
    path === `/api/patients/${PATIENT}/archive-entries` && init.method === "POST" ? json({ code: "NOT_PERMITTED" }, 403) : refuse(path, init));
  await attach(sized(MB + 20, "refused.zip"));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "نعم" }));
  expect(await within(await screen.findByRole("dialog")).findByTestId("archive-save-error")).toBeDefined();
  expect(screen.queryByText("refused.zip")).toBeNull();
});

test("a second device lists the entry tagged «على جهاز: <label>», and «استعراض» names the device that holds it", async () => {
  server = fakeServer(MB);
  const view = show(fakeComputer());
  await keepFirstTime(sized(MB + 10, "spine.zip"));
  view.unmount();
  useBrowser(2);
  const second = fakeComputer();
  show(second);
  await openSection("attachments");
  expect((await screen.findByTestId("attachment-device-tag")).textContent).toBe("على جهاز: Exam room 2");
  expect(screen.queryByTestId("archive-reconnect-banner")).toBeNull();
  fireEvent.click(screen.getByTestId(`view-${String(records()[0]!.body && (records()[0]!.body as Record<string, unknown>)["id"])}`));
  expect((await screen.findByTestId("viewer-message")).textContent).toBe("هذا المرفق محفوظ على جهاز: Exam room 2. استعرضه من ذلك الجهاز.");
  expect(second.picks).toEqual([]);
});

test("«استعراض» on this device: an image shows inline, a zip shows its path to copy with the viewer sentence, a missing file is unavailable", async () => {
  server = fakeServer(MB);
  const computer = fakeComputer();
  show(computer);
  await keepFirstTime(sized(MB + 10, "scan.zip"));
  const zipId = String((records()[0]!.body as Record<string, unknown>)["id"]);
  fireEvent.click(await screen.findByTestId(`view-${zipId}`));
  expect((await screen.findByTestId("viewer-path")).textContent).toBe((records()[0]!.body as Record<string, unknown>)["path"]);
  expect(screen.getByText("يُفتح هذا الملف ببرنامج عرض الأشعة المثبّت على هذا الجهاز.")).toBeDefined();
  fireEvent.click(screen.getByTestId("viewer-copy-path"));
  await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith((records()[0]!.body as Record<string, unknown>)["path"]));
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  await waitFor(() => expect(screen.queryByTestId("attachment-viewer")).toBeNull());

  await attach(sized(MB + 30, "xray.png", "image/png"));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "نعم" }));
  await waitFor(() => expect(records()).toHaveLength(2));
  fireEvent.click(await screen.findByTestId(`view-${String((records()[1]!.body as Record<string, unknown>)["id"])}`));
  expect(await screen.findByTestId("viewer-image")).toBeDefined();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  await waitFor(() => expect(screen.queryByTestId("attachment-viewer")).toBeNull());

  const clinic = [...(computer.archive()!.children.values() as Iterable<FakeDir>)][0]!;
  const folder = [...(clinic.children.values() as Iterable<FakeDir>)].find((dir) => dir.file("scan.zip") !== undefined)!;
  folder.children.delete("scan.zip");
  fireEvent.click(screen.getByTestId(`view-${zipId}`));
  expect((await screen.findByTestId("viewer-message")).textContent).toBe("المرفق غير متاح");
});

test("a cloud attachment opens in the viewer inline, with «تنزيل» and «طباعة»", async () => {
  server = fakeServer(10 * MB);
  show(fakeComputer());
  await attach(sized(2000, "lab.pdf", "application/pdf"));
  fireEvent.click(await screen.findByTestId("view-c1"));
  expect(await screen.findByTestId("viewer-pdf")).toBeDefined();
  expect(screen.getByTestId("viewer-download").textContent).toBe("تنزيل");
  expect(screen.getByTestId("viewer-print").textContent).toBe("طباعة");
  expect(server.calls.some((c) => c.path === "/api/attachments/c1/content")).toBe(true);
});

test("a small zip within the cap uploads to the cloud with no question, and «استعراض» offers «تنزيل» with the viewer sentence rather than showing it", async () => {
  server = fakeServer(10 * MB);
  show(fakeComputer());
  await attach(sized(4000, "dicom-small.zip", "application/zip"));
  await waitFor(() => expect(uploads()).toHaveLength(1));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(await screen.findByTestId("view-c1"));
  expect((await screen.findByTestId("viewer-download")).textContent).toBe("تنزيل");
  expect(screen.getByText("يُفتح هذا الملف ببرنامج عرض الأشعة المثبّت على هذا الجهاز.")).toBeDefined();
  expect(screen.queryByTestId("viewer-pdf")).toBeNull();
  expect(screen.queryByTestId("viewer-print")).toBeNull();
});

test("an entry held on another device offers «إن كان هذا هو الجهاز نفسه، أعد ربط المجلد», which reconnects by hash at once", async () => {
  server = fakeServer(MB);
  const computer = fakeComputer();
  const view = show(computer);
  await keepFirstTime(sized(MB + 10, "ct.zip"), "Radiology PC");
  const id = String((records()[0]!.body as Record<string, unknown>)["id"]);
  view.unmount();
  computer.clearSiteData();
  useBrowser(3);
  computer.onPick(() => computer.archive()!);
  show(computer);
  await openSection("attachments");
  fireEvent.click(await screen.findByTestId(`view-${id}`));
  expect((await screen.findByTestId("viewer-message")).textContent).toBe("هذا المرفق محفوظ على جهاز: Radiology PC. استعرضه من ذلك الجهاز.");
  fireEvent.click(screen.getByRole("button", { name: "إن كان هذا هو الجهاز نفسه، أعد ربط المجلد" }));
  await waitFor(() => expect(screen.getByTestId("attachment-device-tag").textContent).toBe("على هذا الجهاز"));
  const sent = server.calls.find((c) => c.path === "/api/archive/reconnect")!.body as { entries: { id: string; sha256: string }[] };
  expect(sent.entries).toEqual([{ id, sha256: (records()[0]!.body as Record<string, unknown>)["sha256"] }]);
  expect(records()).toHaveLength(1);
  expect(await screen.findByTestId("viewer-path")).toBeDefined();
});

test("the reconnect line is not offered on an entry this device already holds", async () => {
  server = fakeServer(MB);
  show(fakeComputer());
  await keepFirstTime(sized(MB + 10, "here.zip"));
  fireEvent.click(await screen.findByTestId(`view-${String((records()[0]!.body as Record<string, unknown>)["id"])}`));
  await screen.findByTestId("viewer-path");
  expect(screen.queryByRole("button", { name: "إن كان هذا هو الجهاز نفسه، أعد ربط المجلد" })).toBeNull();
});

test("the reconnect banner shows only when an entry held on this device cannot be reached; choosing the folder brings it back", async () => {
  server = fakeServer(MB);
  const computer = fakeComputer();
  const view = show(computer);
  await keepFirstTime(sized(MB + 10, "mri.zip"));
  expect(screen.queryByTestId("archive-reconnect-banner")).toBeNull();
  view.unmount();
  computer.clearSiteData();
  computer.onPick(() => computer.archive()!);
  show(computer);
  await openSection("attachments");
  fireEvent.click(await screen.findByTestId("archive-reconnect"));
  await waitFor(() => expect(screen.queryByTestId("archive-reconnect-banner")).toBeNull());
  expect(server.calls.some((c) => c.path === "/api/archive/reconnect")).toBe(true);
});

test("after site data is cleared, the first-time folder pick reconnects the entries by id and hash, with no device name asked", async () => {
  server = fakeServer(MB);
  const computer = fakeComputer();
  const view = show(computer);
  await keepFirstTime(sized(MB + 10, "ct.zip"), "Radiology PC");
  view.unmount();
  computer.clearSiteData();
  useBrowser(3);
  computer.onPick(() => computer.archive()!);
  show(computer);
  await openSection("attachments");
  expect((await screen.findByTestId("attachment-device-tag")).textContent).toBe("على جهاز: Radiology PC");
  await attach(sized(MB + 40, "next.zip"));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "نعم" }));
  fireEvent.click(await screen.findByTestId("archive-choose-folder"));
  await waitFor(() => expect(records()).toHaveLength(2));
  expect(screen.queryByTestId("archive-device-name")).toBeNull();
  const sent = server.calls.find((c) => c.path === "/api/archive/reconnect")!.body as { entries: { id: string }[] };
  expect(sent.entries.map((e) => e.id)).toEqual([(records()[0]!.body as Record<string, unknown>)["id"]]);
  await waitFor(() => expect(screen.getAllByTestId("attachment-device-tag").map((tag) => tag.textContent)).toEqual(["على هذا الجهاز", "على هذا الجهاز"]));
});

test("removing a device attachment asks once and asks the remove route; the file stays on the computer", async () => {
  server = fakeServer(MB);
  const computer = fakeComputer();
  show(computer);
  await keepFirstTime(sized(MB + 10, "wrong.zip"));
  const id = String((records()[0]!.body as Record<string, unknown>)["id"]);
  fireEvent.click(await screen.findByTestId(`remove-${id}`));
  expect(dialog().textContent).toContain("إزالة المرفق من الزيارة؟");
  fireEvent.click(within(dialog()).getByRole("button", { name: "إزالة" }));
  await waitFor(() => expect(server.calls.some((c) => c.path === `/api/archive-entries/${id}/remove`)).toBe(true));
  await waitFor(() => expect(screen.queryByTestId(`attachment-${id}`)).toBeNull());
  const clinic = [...(computer.archive()!.children.values() as Iterable<FakeDir>)][0]!;
  expect([...(clinic.children.values() as Iterable<FakeDir>)].some((dir) => (dir.file("wrong.zip") as FakeFile | undefined) !== undefined)).toBe(true);
});

test("there is no separate section: no «دراسات محفوظة على الأجهزة», no study-type select, no folder control", async () => {
  server = fakeServer(MB);
  show(fakeComputer());
  await openSection("attachments");
  expect(screen.queryByText(/دراسات محفوظة على الأجهزة/)).toBeNull();
  expect(screen.queryByText("نوع الدراسة")).toBeNull();
  expect(screen.queryByText(/مجلد دراسة/)).toBeNull();
  expect(screen.queryByTestId("archive-panel")).toBeNull();
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(expect.not.arrayContaining(["حفظ ملف كبير على هذا الجهاز"]));
});

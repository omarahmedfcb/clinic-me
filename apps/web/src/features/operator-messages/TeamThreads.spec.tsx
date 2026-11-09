// G2c, the clinic's side: every compose box says the channel carries no patient data; an operator message is answered as a
// thread on it; files go to the message just sent; opening a thread marks it read; the team's messages are the team's.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { OperatorInboxPage } from "./OperatorInboxPage.tsx";
import { OperatorNoticeBar } from "./OperatorNoticeBar.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const wrap = (node: React.ReactNode) => render(<LocaleProvider>{node}</LocaleProvider>);

const OPERATOR_MESSAGE = { id: "m1", body: "Maintenance tonight at 02:00.", sentAt: "2026-11-01T10:00:00Z", readAt: null };
const THREAD = { id: "t1", startedBy: "CLINIC", originMessageId: null, state: "ANSWERED", lastMessageAt: "2026-11-07T10:00:00Z", lastBody: "We have renewed it.", unread: true, createdAt: "2026-11-07T09:00:00Z" };
const MESSAGES = [
  { id: "c1", side: "CLINIC", authorName: "Mona", body: "Please renew our plan.", createdAt: "2026-11-07T09:00:00Z" },
  { id: "x1", side: "TEAM", authorName: null, body: "We have renewed it.", createdAt: "2026-11-07T10:00:00Z" },
];

type Handler = (path: string, init?: RequestInit) => Response | undefined;

function clinic(extra: Handler = () => undefined) {
  return vi.fn(async (path: string, init?: RequestInit) =>
    extra(path, init)
    ?? (path === "/api/operator-messages" ? json({ messages: [OPERATOR_MESSAGE], unread: 1 })
      : path === "/api/team-threads" && init?.method === "POST" ? json({ id: "t-new" }, 201)
      : path === "/api/team-threads" ? json({ threads: [THREAD], unread: 1 })
      : path.endsWith("/messages") && init?.method === "POST" ? json({ id: "c2" }, 201)
      : path.endsWith("/messages") ? json({ messages: MESSAGES })
      : path.endsWith("/files") && init?.method !== "POST" ? json({ attachments: [] })
      : path.endsWith("/read") ? new Response(null, { status: 204 })
      : json({ id: "f1" }, 201)));
}

const posts = (fetchMock: ReturnType<typeof clinic>) => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
const pdf = (name: string, size = 10) => new File([new Uint8Array(size)], name, { type: "application/pdf" });

afterEach(cleanup);

describe("the clinic's conversations with the NOMED team", () => {
  test("every compose box says the channel never carries patient data", async () => {
    wrap(<OperatorInboxPage authFetch={clinic()} />);
    fireEvent.click(await screen.findByTestId("team-thread-new"));
    expect(screen.getByTestId("team-new-no-patient-data").textContent).toMatch(/بيانات عن المرضى|patient data/);
    fireEvent.click(screen.getByTestId("operator-message-reply-m1"));
    expect(screen.getByTestId("operator-reply-m1-no-patient-data")).toBeTruthy();
    fireEvent.click(screen.getByTestId("team-thread-t1"));
    expect(await screen.findByTestId("team-reply-no-patient-data")).toBeTruthy();
  });

  test("answering an operator message starts a thread on that message, and its file goes to the first message", async () => {
    const fetchMock = clinic((path) => (path === "/api/team-threads/t-new/messages" ? json({ messages: [{ ...MESSAGES[0], id: "first" }] }) : undefined));
    wrap(<OperatorInboxPage authFetch={fetchMock} />);
    fireEvent.click(await screen.findByTestId("operator-message-reply-m1"));
    fireEvent.change(screen.getByTestId("operator-reply-m1-body"), { target: { value: "Which night exactly?" } });
    fireEvent.change(screen.getByTestId("operator-reply-m1-files"), { target: { files: [pdf("invoice.pdf")] } });
    fireEvent.click(screen.getByTestId("operator-reply-m1-send"));
    await waitFor(() => expect(posts(fetchMock).some(([path]) => path === "/api/team-threads/t-new/messages/first/files")).toBe(true));
    const start = posts(fetchMock).find(([path]) => path === "/api/team-threads");
    expect(JSON.parse(String(start?.[1]?.body))).toEqual({ body: "Which night exactly?", originMessageId: "m1" });
  });

  test("opening a thread marks it read for this admin, and the team's reply is the team's, not a named operator's", async () => {
    const fetchMock = clinic();
    wrap(<OperatorInboxPage authFetch={fetchMock} />);
    fireEvent.click(await screen.findByTestId("team-thread-t1"));
    expect((await screen.findByTestId("team-message-author-x1")).textContent).toMatch(/فريق NOMED|NOMED team/);
    expect(screen.getByTestId("team-message-author-c1").textContent).toBe("Mona");
    await waitFor(() => expect(posts(fetchMock).some(([path]) => path === "/api/team-threads/t1/read")).toBe(true));
  });

  test("a file cut at the upload edge says the message went and names the file, never that nothing was sent", async () => {
    const fetchMock = clinic((path, init) => (path.endsWith("/files") && init?.method === "POST" ? new Response("{\"message\":\"File too large\"}", { status: 413 }) : undefined));
    wrap(<OperatorInboxPage authFetch={fetchMock} />);
    fireEvent.click(await screen.findByTestId("team-thread-t1"));
    fireEvent.change(await screen.findByTestId("team-reply-body"), { target: { value: "The contract." } });
    fireEvent.change(screen.getByTestId("team-reply-files"), { target: { files: [pdf("contract.pdf")] } });
    fireEvent.click(screen.getByTestId("team-reply-send"));
    const problem = await screen.findByTestId("team-reply-problem");
    expect(problem.textContent).toContain("contract.pdf");
    expect(problem.textContent).toMatch(/أُرسلت الرسالة|message was sent/);
    expect(problem.textContent).toMatch(/5 ميغابايت|5 MB/);
  });

  test("over three files keeps the first three and says so; a file over 5 MB is never sent", async () => {
    const fetchMock = clinic();
    wrap(<OperatorInboxPage authFetch={fetchMock} />);
    fireEvent.click(await screen.findByTestId("team-thread-new"));
    fireEvent.change(screen.getByTestId("team-new-files"), { target: { files: [pdf("a.pdf"), pdf("b.pdf"), pdf("c.pdf"), pdf("d.pdf"), pdf("big.pdf", 5 * 1024 * 1024 + 1)] } });
    const problems = screen.getAllByTestId("team-new-problem").map((node) => node.textContent ?? "");
    expect(problems.some((line) => line.includes("big.pdf"))).toBe(true);
    expect(problems.some((line) => /3 ملفات|3 files/.test(line))).toBe(true);
  });

  test("a failed load of the conversations says so, never 'no conversations'", async () => {
    wrap(<OperatorInboxPage authFetch={clinic((path) => (path === "/api/team-threads" ? json({}, 500) : undefined))} />);
    await screen.findByTestId("team-threads-failed");
    expect(screen.queryByText(/لا توجد محادثات|No conversations/)).toBeNull();
  });
});

describe("an operator message's files in the clinic", () => {
  test("are listed under the message, and each downloads this clinic's copy by the message and file id", async () => {
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:stub");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const withFile = { ...OPERATOR_MESSAGE, files: [{ id: "f1", fileName: "prices.pdf", contentType: "application/pdf", sizeBytes: 4096 }] };
    const fetchMock = clinic((path) =>
      path === "/api/operator-messages" ? json({ messages: [withFile], unread: 1 })
      : path === "/api/operator-messages/m1/files/f1/content" ? new Response(new Blob(["%PDF"]), { status: 200 })
      : undefined);
    wrap(<OperatorInboxPage authFetch={fetchMock} />);
    fireEvent.click(await screen.findByTestId("operator-file-m1-f1"));
    await waitFor(() => expect(fetchMock.mock.calls.some(([path]) => path === "/api/operator-messages/m1/files/f1/content")).toBe(true));
    expect(screen.getByText("prices.pdf")).toBeTruthy();
  });
});

describe("the bar on every screen", () => {
  test("counts this admin's unread team replies, with no operator message unread", async () => {
    const authFetch = vi.fn(async (path: string) => (path === "/api/operator-messages/unread" ? json({ unread: 0 }) : json({ threads: [THREAD], unread: 1 })));
    wrap(<OperatorNoticeBar authFetch={authFetch} onOpen={() => {}} />);
    expect((await screen.findByTestId("operator-notice-bar")).textContent).toMatch(/فريق NOMED: 1|NOMED team: 1/);
  });
});

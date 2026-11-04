// Step 6.6's screen: each future-dated exception is put to the clinic admin. One-branch ones can be kept or copied to the
// new branch; an every-branch one can only be acknowledged; a decided one offers nothing; the answer sent is the one chosen.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { ExceptionReviewPanel } from "./ExceptionReviewPanel.tsx";

const BRANCH = "55555555-5555-4555-8555-555555555555";
const exception = (scope: string) => ({ id: `e-${scope}`, date: "2026-12-01", type: "HOLIDAY", scope, branchName: scope === "ONE_BRANCH" ? "Main" : null, doctorName: "Dr Dina", startTime: null, endTime: null, reason: "conference" });
const ITEMS = [
  { id: "one", decision: null, exception: exception("ONE_BRANCH") },
  { id: "every", decision: null, exception: exception("EVERY_BRANCH") },
  { id: "done", decision: "KEEP", exception: exception("ONE_BRANCH") },
];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function renderPanel(answer: (init?: RequestInit) => Response = () => json({ decision: "COPY_TO_NEW_BRANCH" })) {
  const authFetch = vi.fn(async (_path: string, init?: RequestInit) => (init?.method === "PUT" ? answer(init) : json({ items: ITEMS })));
  const onDecided = vi.fn();
  render(<LocaleProvider><ExceptionReviewPanel authFetch={authFetch} branchId={BRANCH} branchName="Miami" onDecided={onDecided} /></LocaleProvider>);
  return { authFetch, onDecided };
}

afterEach(cleanup);

describe("reviewing future-dated exceptions after a branch is created", () => {
  test("a one-branch exception can be copied to the new branch, and the copy decision is what is sent", async () => {
    const { authFetch, onDecided } = renderPanel();
    fireEvent.click(await screen.findByTestId("review-copy-one"));
    await waitFor(() => expect(onDecided).toHaveBeenCalled());
    const put = authFetch.mock.calls.find(([, init]) => init?.method === "PUT")!;
    expect(put[0]).toBe(`/api/branches/${BRANCH}/exception-review/one`);
    expect(JSON.parse(String(put[1]!.body))).toEqual({ decision: "COPY_TO_NEW_BRANCH" });
  });

  test("an every-branch exception offers no copy, only an acknowledgement that sends KEEP", async () => {
    const { authFetch } = renderPanel(() => json({ decision: "KEEP" }));
    await screen.findByTestId("review-item-every");
    expect(screen.queryByTestId("review-copy-every")).toBeNull();
    fireEvent.click(screen.getByTestId("review-keep-every"));
    await waitFor(() => expect(authFetch.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true));
    expect(JSON.parse(String(authFetch.mock.calls.find(([, init]) => init?.method === "PUT")![1]!.body))).toEqual({ decision: "KEEP" });
  });

  test("a decided exception offers no buttons", async () => {
    renderPanel();
    expect(await screen.findByTestId("review-decided-done")).toBeTruthy();
    expect(screen.queryByTestId("review-keep-done")).toBeNull();
    expect(screen.queryByTestId("review-copy-done")).toBeNull();
  });

  test("a failed read says so instead of claiming there is nothing to review", async () => {
    const authFetch = vi.fn(async () => json({}, 500));
    render(<LocaleProvider><ExceptionReviewPanel authFetch={authFetch} branchId={BRANCH} branchName="Miami" onDecided={vi.fn()} /></LocaleProvider>);
    expect(await screen.findByTestId("exception-review-failed")).toBeTruthy();
  });

  test("a refusal is shown as a sentence", async () => {
    const { onDecided } = renderPanel(() => json({ code: "ALREADY_DECIDED", params: { status: "KEEP" } }, 422));
    fireEvent.click(await screen.findByTestId("review-keep-one"));
    expect((await screen.findByTestId("exception-review-refusal")).textContent).toContain("KEEP");
    expect(onDecided).not.toHaveBeenCalled();
  });
});

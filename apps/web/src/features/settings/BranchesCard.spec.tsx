// Step 8 (BRANCHES-DESIGN §9 A) on the clinic admin's screen: the limit decides whether a branch can be added; the second
// branch tells the admin what changes (Q9) and reloads the session; refusals say why; the grace flow sends the admin's choice.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { BranchesCard } from "./BranchesCard.tsx";

const MAIN = { id: "b1", name: "الفرع الرئيسي", nameEn: null, address: "Cairo", addressEn: null, phone: "+201000000001", secondaryPhone: null, printedWorkingHours: null,
  receiptPrefix: null, invoicePrefix: null, isDefault: true, status: "ACTIVE", suspendedAt: null, prefixesFixed: false };
const MIAMI = { ...MAIN, id: "b2", name: "فرع ميامي", isDefault: false, receiptPrefix: "MI", invoicePrefix: "MI", prefixesFixed: true };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function renderCard(answers: { branches: unknown[]; max: number; grace?: unknown; requests?: unknown[]; post?: Response; suspend?: Response }) {
  const active = (answers.branches as { status: string }[]).filter((b) => b.status === "ACTIVE").length;
  const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/branches" && init?.method === "POST") return answers.post ?? json({ id: "b9", reviewCount: 0, activeBranches: active + 1 }, 201);
    if (path === "/api/branches") return json({ maxBranches: answers.max, branches: answers.branches });
    if (path === "/api/branch-limit/choice") return json({});
    if (path === "/api/branch-limit") return json({ maxBranches: answers.max, activeBranches: active, excess: Math.max(0, active - answers.max), grace: answers.grace ?? null,
      branches: (answers.branches as { id: string; name: string; isDefault: boolean }[]).map((b) => ({ ...b, futureBookings: 0 })) });
    if (path === "/api/branch-requests" && init?.method === "POST") return json({ id: "r1", requestedLimit: answers.max + 1, status: "PENDING" }, 201);
    if (path === "/api/branch-requests") return json({ maxBranches: answers.max, requests: answers.requests ?? [] });
    if (path.endsWith("/suspend")) return answers.suspend ?? json({ id: "b2" });
    if (path.endsWith("/exception-review")) return json({ items: [] });
    return json({});
  });
  const onBecameMultiBranch = vi.fn();
  render(<LocaleProvider><BranchesCard authFetch={authFetch} onBecameMultiBranch={onBecameMultiBranch} /></LocaleProvider>);
  return { authFetch, onBecameMultiBranch };
}
const sent = (authFetch: ReturnType<typeof vi.fn>, path: string, method: string) =>
  authFetch.mock.calls.filter(([p, i]) => p === path && (i as RequestInit | undefined)?.method === method).map(([, i]) => JSON.parse((i as RequestInit).body as string) as unknown);

afterEach(cleanup);

describe("the clinic admin's branches", () => {
  test("at the limit no branch can be added, and the request asks for one more than the limit", async () => {
    const { authFetch } = renderCard({ branches: [MAIN], max: 1 });
    fireEvent.click(await screen.findByTestId("branch-request-limit"));
    await waitFor(() => expect(sent(authFetch, "/api/branch-requests", "POST")).toEqual([{ requestedLimit: 2 }]));
    expect(screen.queryByTestId("branch-add")).toBeNull();
  });

  test("the first branch beyond the main one tells the admin what changes, and reloads the session", async () => {
    const { authFetch, onBecameMultiBranch } = renderCard({ branches: [MAIN], max: 2 });
    fireEvent.click(await screen.findByTestId("branch-add"));
    fireEvent.change(screen.getByTestId("branch-name"), { target: { value: "فرع ميامي" } });
    fireEvent.change(screen.getByTestId("branch-prefix"), { target: { value: "MI" } });
    fireEvent.change(screen.getByTestId("branch-address"), { target: { value: "Alexandria" } });
    fireEvent.change(screen.getByTestId("branch-phone"), { target: { value: "01000000002" } });
    fireEvent.click(screen.getByTestId("branch-save"));
    expect((await screen.findByTestId("branches-now-multi")).textContent).toContain(t("settings.branches.nowMulti").slice(0, 20));
    expect(onBecameMultiBranch).toHaveBeenCalledTimes(1);
    expect(sent(authFetch, "/api/branches", "POST")).toEqual([
      { name: "فرع ميامي", address: "Alexandria", phone: "01000000002", secondaryPhone: null, printedWorkingHours: null, receiptPrefix: "MI", invoicePrefix: "MI" },
    ]);
  });

  test("a branch with unanswered exception reviews offers them, and a branch without offers nothing", async () => {
    renderCard({ branches: [{ ...MAIN, pendingReviews: 0 }, { ...MIAMI, pendingReviews: 2 }], max: 2 });
    const open = await screen.findByTestId("branch-review-b2");
    expect(open.textContent).toContain("2");
    expect(screen.queryByTestId("branch-review-b1")).toBeNull();
    fireEvent.click(open);
    expect(await screen.findByTestId("exception-review-b2")).toBeTruthy();
  });

  test("creating a branch that opened reviews shows them at once", async () => {
    const branches: unknown[] = [MAIN];
    renderCard({ branches, max: 2, post: json({ id: "b2", reviewCount: 1, activeBranches: 2 }, 201) });
    fireEvent.click(await screen.findByTestId("branch-add"));
    branches.push({ ...MIAMI, pendingReviews: 1 });
    fireEvent.change(screen.getByTestId("branch-name"), { target: { value: "Miami" } });
    fireEvent.change(screen.getByTestId("branch-prefix"), { target: { value: "MI" } });
    fireEvent.change(screen.getByTestId("branch-address"), { target: { value: "Alexandria" } });
    fireEvent.change(screen.getByTestId("branch-phone"), { target: { value: "01000000002" } });
    fireEvent.click(screen.getByTestId("branch-save"));
    expect(await screen.findByTestId("exception-review-b2")).toBeTruthy();
  });

  test("a refused suspension says how many bookings are ahead and from when", async () => {
    renderCard({ branches: [MAIN, MIAMI], max: 2, suspend: json({ code: "BRANCH_HAS_FUTURE_BOOKINGS", params: { count: 3, at: "2026-11-10T09:00:00.000Z" } }, 409) });
    fireEvent.click(await screen.findByTestId("branch-suspend-b2"));
    fireEvent.change(screen.getByTestId("branch-suspend-reason"), { target: { value: "closing" } });
    fireEvent.click(screen.getByTestId("branch-suspend-confirm"));
    const refusal = await screen.findByTestId("branches-refusal");
    expect(refusal.textContent).toContain("3");
    expect(refusal.textContent).toContain("2026-11-10");
  });

  test("when the operator lowered the limit, the grace chooser sends exactly the admin's choice", async () => {
    const { authFetch } = renderCard({ branches: [MAIN, MIAMI], max: 1, grace: { id: "g1", status: "OPEN", endsAt: "2026-12-01T00:00:00.000Z", deferredReason: null, chosen: [] } });
    const grace = await screen.findByTestId("branch-grace");
    fireEvent.click(grace.querySelectorAll("input[type=checkbox]")[1]!);
    fireEvent.click(screen.getByTestId("branch-grace-choose"));
    await waitFor(() => expect(sent(authFetch, "/api/branch-limit/choice", "PUT")).toEqual([{ branchIds: ["b2"] }]));
  });

  test("a prefix whose numbers were issued is shown fixed and not offered for editing", async () => {
    renderCard({ branches: [MAIN, MIAMI], max: 2 });
    const row = await screen.findByTestId("branch-b2");
    fireEvent.click(row.querySelector("button")!);
    expect((screen.getByTestId("branch-prefix") as HTMLInputElement).disabled).toBe(true);
  });
});

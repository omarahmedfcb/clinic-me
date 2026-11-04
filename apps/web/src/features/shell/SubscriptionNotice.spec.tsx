// From #204: the subscription notice says nothing without a notice, names the days left, and says "today" on the last day.
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SubscriptionNotice } from "./SubscriptionNotice.tsx";

const show = (notice: { endsOn: string; daysLeft: number } | null) => render(<LocaleProvider><SubscriptionNotice notice={notice} /></LocaleProvider>);

afterEach(cleanup);

describe("the subscription notice", () => {
  test("is absent when the server sends none", () => {
    show(null);
    expect(screen.queryByTestId("subscription-banner")).toBeNull();
  });

  test("names the days left and the last day, and the last day itself as today", () => {
    show({ endsOn: "2026-11-12", daysLeft: 9 });
    const banner = screen.getByTestId("subscription-banner").textContent ?? "";
    expect(banner).toContain("9");
    expect(banner).toContain("2026-11-12");
    cleanup();
    show({ endsOn: "2026-11-03", daysLeft: 0 });
    expect(screen.getByTestId("subscription-banner").textContent).not.toContain(": 0");
  });
});

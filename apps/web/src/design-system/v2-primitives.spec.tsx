// DESIGN-SYSTEM.md v2 §4: the shared primitives of stage one, each held to the shape the mockups give it, and the motion to its
// reduced-motion rule. Shapes are asserted through the token utilities, so a theme restyles them without touching this file.
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Users } from "lucide-react";
import { LocaleProvider } from "../i18n/locale-context.tsx";
import { ActionBar } from "./ActionBar.tsx";
import { DataTable, EmptyState } from "./display.tsx";
import { HeroCard } from "./HeroCard.tsx";
import { useCountUp } from "./motion.ts";
import { RowCard } from "./RowCard.tsx";
import { StatCell, StatStrip, Tile } from "./StatTiles.tsx";
import { StatusPill } from "./StatusPill.tsx";
import { FilterPills, Pagination } from "./table-controls.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const inLocale = (node: React.ReactNode) => render(<LocaleProvider>{node}</LocaleProvider>);

describe("StatStrip, the doctor's and admin's tiles", () => {
  test("one card, its cells split by dividers, each with an icon circle, a large number and a label", () => {
    inLocale(
      <StatStrip testId="strip">
        <StatCell label="Arrived" value={3} icon={Users} tone="success" testId="a" />
        <StatCell label="Waiting" value={5} icon={Users} tone="warning" testId="b" />
      </StatStrip>,
    );
    expect(screen.getByTestId("strip").className).toContain("shadow-card");
    expect(screen.getByTestId("b").className).toContain("border-s");
    expect(screen.getByTestId("a").className).not.toContain("border-s");
    expect(screen.getByTestId("a-icon").className).toContain("bg-success-soft");
    expect(screen.getByTestId("a-value").textContent).toBe("3");
    expect(screen.getByTestId("a-value").className).toContain("text-3xl");
    expect(screen.getByText("Waiting")).toBeTruthy();
  });

  test("a failed read says it could not load, never zero; a cell with somewhere to go is a button", () => {
    const open = vi.fn();
    inLocale(<StatStrip testId="s"><StatCell label="L" value={null} icon={Users} testId="c" onOpen={open} /></StatStrip>);
    expect(screen.getByTestId("c-value").textContent).toBe("تعذّر التحميل");
    fireEvent.click(screen.getByTestId("c"));
    expect(open).toHaveBeenCalled();
  });
});

describe("Tile, the alert form", () => {
  test("soft-tinted with a tinted number and an icon circle when it is an alert, plain when it is not", () => {
    inLocale(<><Tile label="Late" value={5} tone="danger" icon={Users} testId="late" /><Tile label="Booked" value={2} icon={Users} testId="booked" /></>);
    expect(screen.getByTestId("late").className).toContain("bg-danger-soft");
    expect(screen.getByTestId("late-value").className).toContain("text-danger");
    expect(screen.getByTestId("late-icon")).toBeTruthy();
    expect(screen.getByTestId("booked").className).toContain("bg-surface");
  });
});

describe("StatusPill", () => {
  test("the existing status colours with a small icon before the label", () => {
    inLocale(<StatusPill status="WAITING" />);
    const pill = screen.getByTestId("status-pill");
    expect(pill.className).toContain("bg-green-strong");
    expect(pill.querySelector("svg")).not.toBeNull();
    expect(pill.textContent).toBe("في الانتظار");
  });

  test("a cancellation is still struck through", () => {
    inLocale(<StatusPill status="CANCELLED" />);
    expect(screen.getByTestId("status-pill").className).toContain("line-through");
  });
});

describe("RowCard", () => {
  test("a person's row: avatar initials, the name, a line under it, and trailing content", () => {
    inLocale(<RowCard name="سلمى طارق الديب" meta="9:00" trailing={<button type="button">x</button>} testId="row" />);
    expect(screen.getByTestId("avatar-initials").textContent).toBe("سد");
    expect(screen.getByTestId("row").className).toContain("rounded-xl");
    expect(screen.getByText("9:00")).toBeTruthy();
    expect(screen.getByRole("button", { name: "x" })).toBeTruthy();
  });
});

describe("HeroCard", () => {
  test("solid teal, a label pill, and arcs that are decoration only", () => {
    render(<HeroCard label="Next" testId="hero"><p>body</p></HeroCard>);
    const hero = screen.getByTestId("hero");
    expect(hero.className).toContain("bg-primary");
    expect(hero.className).toContain("text-white");
    expect(hero.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    expect(screen.getByText("Next").className).toContain("rounded-full");
  });
});

describe("ActionBar", () => {
  test("sticky at the bottom, the primary action, the secondary ones, and the autosave status as a live pill", () => {
    render(<ActionBar primary={<button type="button">End</button>} secondary={<button type="button">Draft</button>} status={{ tone: "success", label: "Saved" }} />);
    const bar = screen.getByTestId("action-bar");
    expect(bar.className).toContain("sticky");
    expect(bar.className).toContain("bottom-0");
    expect(screen.getByRole("status").textContent).toBe("Saved");
    expect(screen.getByRole("button", { name: "End" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Draft" })).toBeTruthy();
  });
});

describe("EmptyState", () => {
  test("a soft icon circle, one sentence and one action", () => {
    render(<EmptyState title="None" message="Add one." action={<button type="button">Add</button>} />);
    expect(screen.getByTestId("empty-state-icon").className).toContain("bg-primary-soft");
    expect(screen.getByText("Add one.")).toBeTruthy();
  });
});

describe("DataTable, FilterPills and Pagination", () => {
  const table = (banded?: boolean) =>
    render(<DataTable banded={banded} columns={[{ key: "a", header: "A", render: (row: { a: string }) => row.a }]} rows={[{ a: "x" }]} rowKey={(row) => row.a} />);

  test("the soft header band is opt-in, so a screen not rebuilt keeps its table", () => {
    table(true);
    expect(screen.getByText("A").closest("tr")?.className).toContain("bg-surface-sunken");
    cleanup();
    table();
    expect(screen.getByText("A").closest("tr")?.className).not.toContain("bg-surface-sunken");
  });

  test("filter pills say which one is on, and a click picks another", () => {
    const pick = vi.fn();
    render(<FilterPills value="all" onChange={pick} options={[{ value: "all", label: "All" }, { value: "done", label: "Done" }]} testId="pills" />);
    expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(pick).toHaveBeenCalledWith("done");
  });

  test("pagination: the summary, the current page marked, and the ends disabled", () => {
    const go = vi.fn();
    inLocale(<Pagination page={0} pageSize={5} total={12} onPage={go} />);
    expect(screen.getByTestId("pagination-summary").textContent).toBe("عرض 5 من 12");
    expect(screen.getByRole("button", { name: "1" }).getAttribute("aria-current")).toBe("page");
    expect((screen.getByTestId("pagination-previous") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "3" }));
    expect(go).toHaveBeenCalledWith(2);
  });
});

describe("motion", () => {
  function Counter({ value }: { value: number | null }) {
    return <span data-testid="n">{useCountUp(value)}</span>;
  }

  test("under prefers-reduced-motion a number is its final value at once", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), addEventListener: () => {}, removeEventListener: () => {} }));
    render(<Counter value={40} />);
    expect(screen.getByTestId("n").textContent).toBe("40");
  });

  test("otherwise it counts up on first load and lands on the final value", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    render(<Counter value={40} />);
    expect(Number(screen.getByTestId("n").textContent)).toBeLessThan(40);
    act(() => { vi.advanceTimersByTime(700); });
    expect(screen.getByTestId("n").textContent).toBe("40");
  });
});

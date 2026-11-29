// DESIGN-SYSTEM.md §1 and §3 (2026-11-29): cards, tiles and list rows take their spacing from the shared tokens, and a tile's
// label is one step up; so every screen built on these follows, and a screen-local padding cannot creep back in through them.
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../i18n/locale-context.tsx";
import { Card, DataTable } from "./display.tsx";
import { Tile } from "../features/home/HomeTiles.tsx";

afterEach(cleanup);

describe("density through the shared tokens", () => {
  test("a card's header and body use the card tokens", () => {
    render(<Card title="T"><p>body</p></Card>);
    expect(screen.getByText("T").closest("header")?.className).toContain("px-card-x py-card-y");
    expect(screen.getByText("body").parentElement?.className).toContain("px-card-x py-card-y");
  });

  test("a tile is compact: the tile tokens, a text-xl figure, and a text-sm label", () => {
    render(<LocaleProvider><Tile label="Bookings" value={12} testId="t" /></LocaleProvider>);
    expect(screen.getByTestId("t").className).toContain("px-tile-x py-tile-y");
    expect(screen.getByTestId("t-value").className).toContain("text-xl");
    expect(screen.getByText("Bookings").className).toContain("text-sm");
  });

  test("a table's rows and headers use the row token", () => {
    render(<DataTable columns={[{ key: "a", header: "A", render: (row: { a: string }) => row.a }]} rows={[{ a: "x" }]} rowKey={(row) => row.a} />);
    expect(screen.getByText("A").className).toContain("py-row");
    expect(screen.getByText("x").className).toContain("py-row");
  });
});

// The drawn chart (#286 review): a picked tooth is shown by a thicker primary-colour outline, and a tooth's marks sit inside its crown.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Odontogram } from "./Odontogram.tsx";

const outlineOf = (tooth: string) => screen.getByTestId(`tooth-${tooth}`).querySelector("path[data-part='outline']")!;

const lineWidth = (el: Element) => Number(Array.from(el.attributes).find((a) => a.name.endsWith("width"))?.value);

afterEach(cleanup);

describe("the drawn odontogram", () => {
  test("picking a tooth outlines it thicker in the primary colour, and only that tooth", () => {
    render(<Odontogram value={{ dentition: "PERMANENT", teeth: {} }} onChange={vi.fn()} />);
    expect(outlineOf("16").getAttribute("stroke")).toBe("var(--color-ink)");
    fireEvent.click(screen.getByTestId("tooth-16"));
    expect(outlineOf("16").getAttribute("stroke")).toBe("var(--color-primary)");
    expect(lineWidth(outlineOf("16"))).toBeGreaterThan(lineWidth(outlineOf("17")));
    expect(outlineOf("17").getAttribute("stroke")).toBe("var(--color-ink)");
  });

  test("a tooth's mark is written at its crown's centre, with its number beside it", () => {
    render(<Odontogram value={{ dentition: "MIXED", teeth: { "85": { tooth: ["RETAINED_ROOT", "EXTRACTION_INDICATED"] } } }} />);
    const texts = Array.from(screen.getByTestId("tooth-85").querySelectorAll("text"));
    const mark = texts.find((t) => t.textContent === "RR+")!;
    const crown = screen.getByTestId("tooth-85").querySelector("g[transform]")!.getAttribute("transform")!;
    expect(crown.endsWith(`${mark.getAttribute("x")} ${mark.getAttribute("y")})`)).toBe(true);
    expect(texts.map((t) => t.textContent)).toContain("85");
  });
});

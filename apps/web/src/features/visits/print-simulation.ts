// For tests: which sheets the print stylesheet would leave on paper, from its own display:none rules matched against the live DOM.
// jsdom does not apply @media print, so the rules are read from PRINT_STYLESHEET rather than restated beside the assertion.
import { PRINT_STYLESHEET } from "./print-styles.ts";

const HIDING = [...PRINT_STYLESHEET.matchAll(/^\s*([^/{}\n][^{}\n]*?)\s*\{\s*display:\s*none\s*!important;\s*\}/gm)].map((match) => match[1]!.trim());

export function printedSheets(root: Document = document): string[] {
  const hidden = HIDING.flatMap((selector) => [...root.querySelectorAll(selector)]);
  return [...root.querySelectorAll(".print-sheet")]
    .filter((sheet) => !hidden.some((element) => element === sheet || element.contains(sheet)))
    .map((sheet) => sheet.getAttribute("data-sheet") ?? "?");
}

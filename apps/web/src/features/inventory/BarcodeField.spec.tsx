// INVENTORY-DESIGN §2: a keyboard-wedge scanner is simulated exactly as it behaves: it types the code, then presses Enter.
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { BarcodeField } from "./BarcodeField.tsx";

afterEach(cleanup);

const scan = (field: HTMLElement, code: string) => {
  fireEvent.change(field, { target: { value: code } });
  fireEvent.keyDown(field, { key: "Enter" });
};

test("a scan (typed text, then Enter) submits the code once, clears the field, and never submits the form around it", () => {
  const onScan = vi.fn();
  const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
  render(<LocaleProvider><form onSubmit={onSubmit}><BarcodeField label="Barcode" onScan={onScan} /></form></LocaleProvider>);
  const field = screen.getByTestId("barcode-field") as HTMLInputElement;
  scan(field, " 6221234567890 ");
  expect(onScan.mock.calls).toEqual([["6221234567890"]]);
  expect(field.value).toBe("");
  expect(onSubmit).not.toHaveBeenCalled();
});

test("typing without Enter submits nothing, and Enter on an empty field submits nothing", () => {
  const onScan = vi.fn();
  render(<LocaleProvider><BarcodeField label="Barcode" onScan={onScan} /></LocaleProvider>);
  const field = screen.getByTestId("barcode-field");
  fireEvent.change(field, { target: { value: "622" } });
  fireEvent.keyDown(field, { key: "Tab" });
  scan(field, "   ");
  expect(onScan).not.toHaveBeenCalled();
});

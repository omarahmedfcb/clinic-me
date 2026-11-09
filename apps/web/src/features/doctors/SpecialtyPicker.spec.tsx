// Release F1: the picker offers all eleven, keeps the order picked, and says when none is picked (the order saved: DoctorFields.spec).
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SPECIALTY_CODES, SpecialtyPicker } from "./SpecialtyPicker.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Harness({ onChange }: { onChange: (next: string[]) => void }) {
  const [selected, setSelected] = useState<string[]>([]);
  return <SpecialtyPicker selected={selected} disabled={false} onChange={(next) => { setSelected(next); onChange(next); }} />;
}

describe("the specialty picker (release F1)", () => {
  test("offers all eleven, says when none is picked, and keeps the order picked", () => {
    const onChange = vi.fn();
    render(<LocaleProvider><Harness onChange={onChange} /></LocaleProvider>);
    for (const code of SPECIALTY_CODES) expect(screen.getByTestId(`specialty-${code}`)).toBeDefined();
    expect(screen.getByTestId("specialty-none")).toBeDefined();
    fireEvent.click(screen.getByTestId("specialty-ENT"));
    fireEvent.click(screen.getByTestId("specialty-DERMATOLOGY"));
    expect(onChange).toHaveBeenLastCalledWith(["ENT", "DERMATOLOGY"]);
    expect(screen.queryByTestId("specialty-none")).toBeNull();
    fireEvent.click(screen.getByTestId("specialty-ENT"));
    expect(onChange).toHaveBeenLastCalledWith(["DERMATOLOGY"]);
  });
});

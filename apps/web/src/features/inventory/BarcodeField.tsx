// INVENTORY-DESIGN §2: a USB keyboard-wedge scanner types the code and presses Enter, so Enter here submits the code and never the
// form around it; the field clears for the next scan. No driver, and typing a code by hand works the same way.
import { useState } from "react";
import { TextInput } from "../../design-system/fields.tsx";

export function BarcodeField({ label, onScan, testId = "barcode-field", autoFocus = false }: {
  label: string; onScan: (code: string) => void; testId?: string; autoFocus?: boolean;
}) {
  const [value, setValue] = useState("");
  return (
    <TextInput
      label={label}
      value={value}
      inputMode="numeric"
      autoComplete="off"
      autoFocus={autoFocus}
      maxLength={64}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        const code = value.trim();
        setValue("");
        if (code !== "") onScan(code);
      }}
      data-testid={testId}
    />
  );
}

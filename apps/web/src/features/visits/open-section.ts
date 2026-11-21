// Test helper since 2026-11-21: an empty visit-screen section starts folded, so a spec opens it the way a doctor would, by its header.
import { fireEvent, screen } from "@testing-library/react";

export async function openSection(id: string): Promise<void> {
  const toggle = await screen.findByTestId(`section-${id}-toggle`);
  if (toggle.getAttribute("aria-expanded") !== "true") fireEvent.click(toggle);
}

// Test helper: most visit-screen sections start folded (2026-11-27), so a spec opens one the way a doctor would, by its header.
import { fireEvent, screen } from "@testing-library/react";

export async function openSection(id: string): Promise<void> {
  const toggle = await screen.findByTestId(`section-${id}-toggle`);
  if (toggle.getAttribute("aria-expanded") !== "true") fireEvent.click(toggle);
}

// Test helper: a folded section is opened the way a doctor would, by its header; one the v2 layout renders as a card body is already open.
import { fireEvent, screen, waitFor } from "@testing-library/react";

export async function openSection(id: string): Promise<void> {
  const section = await waitFor(() => {
    const found = document.querySelector(`[data-section="${id}"]`);
    if (found === null) throw new Error(`no section ${id}`);
    return found;
  });
  if (section.getAttribute("data-open") !== "true") fireEvent.click(screen.getByTestId(`section-${id}-toggle`));
}

import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";

/**
 * A search that finds nothing offers to register the patient — PR 7a's third guard.
 *
 * The gap it closes: `POST /patients` existed and nothing in the client called it, so a walk-in
 * whose name was not already recorded could not be booked at all. The dialog showed an empty list
 * and no way forward, which is the same shape as the visit screen shipping with no entry point.
 *
 * Also asserts the offer is absent before a search has run. An untouched dialog inviting you to
 * register someone nobody has looked for would produce duplicates, which is what the search exists
 * to prevent.
 */

vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("../auth/session.tsx");
  return { ...actual, useSession: () => ({ me: { permissions: {} }, authFetch: async () => new Response("[]") }) };
});


const { BookAppointmentDialog } = await import("./BookAppointmentDialog.tsx");

function renderDialog() {
  return render(
    <LocaleProvider>
      <BookAppointmentDialog
        open
        onOpenChange={() => {}}
        doctors={[{ id: "d1", fullName: "هشام محمود الديب", isActive: true } as never]}
        pinnedDoctorId={null}
        busy={false}
        // Every call answers with an empty array: no services, no slots, and crucially no patients.
        authFetch={async () => new Response("[]", { headers: { "content-type": "application/json" } })}
        onBook={() => {}}
      />
    </LocaleProvider>,
  );
}

const intakeButton = () => screen.queryByRole("button", { name: /مريض جديد|New patient/ });

afterEach(cleanup);

describe("booking with no matching patient", () => {
  test("offers to register one", async () => {
    renderDialog();

    fireEvent.change(screen.getByLabelText(/المريض|Patient/), {
      target: { value: "اسم غير مسجل" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^بحث$|^Search$/ }));

    await waitFor(() => expect(intakeButton()).not.toBeNull());
  });

  test("does not offer before a search has run", () => {
    renderDialog();
    expect(intakeButton()).toBeNull();
  });
});


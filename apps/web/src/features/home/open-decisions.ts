// The bell's notice for a pending booking or a new transfer opens the doctor's decisions list on the home: it navigates to "/",
// and the list, once loaded or already shown, reloads and scrolls itself into view.
export const DECISION_KINDS: ReadonlySet<string> = new Set(["BOOKING_PENDING_APPROVAL", "TRANSFER_REQUESTED"]);
export const OPEN_DECISIONS_EVENT = "clinic-os:open-decisions";

let requested = false;

export function requestDecisions(navigate: (path: string) => void): void {
  requested = true;
  navigate("/");
  window.dispatchEvent(new Event(OPEN_DECISIONS_EVENT));
}

export function takeDecisionsRequest(): boolean {
  const was = requested;
  requested = false;
  return was;
}

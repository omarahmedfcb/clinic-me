// WhatsApp consent at the desk (ruled 2026-11-18): the booking dialog's box names the patient's number and sends the tick, a patient who
// already consents is told so instead; the file shows who recorded it and when, and revokes only with a reason.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SlotDialog } from "../appointments/SlotDialog.tsx";
import { WhatsAppConsentPanel } from "./WhatsAppConsentPanel.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const patient = { id: "p1", fullNameAr: "منى السيد", fullNameEn: null, phoneE164: "+201001234567", dateOfBirth: "1990-01-01", status: "ACTIVE", missingIntakeFields: [] };
const none = { state: "NONE", source: null, recordedBy: null, recordedAt: null, clinicTime: null, reason: null, phoneE164: patient.phoneE164 };
const granted = { ...none, state: "GRANTED", source: "DESK_VERBAL", recordedBy: "سارة الاستقبال", recordedAt: "2026-11-18T08:00:00.000Z", clinicTime: "2026-11-18 10:00" };

afterEach(cleanup);

function dialog(consent: unknown) {
  const posts: Array<Record<string, unknown>> = [];
  const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path.startsWith("/api/services")) return json([{ id: "s1", nameAr: "كشف", durationMinutes: 20, priceMinor: 30000, isActive: true }]);
    if (path.startsWith("/api/availability")) return json({ slots: [{ slotToken: "tok-1", startsAt: "2026-11-19T08:00:00.000Z", endsAt: "2026-11-19T08:20:00.000Z" }] });
    if (path.startsWith("/api/patients?")) return json([patient]);
    if (path.endsWith("/whatsapp-consent")) return json(consent);
    if (path === "/api/appointments") { posts.push(JSON.parse(String(init?.body)) as Record<string, unknown>); return json({ ok: true, appointmentId: "a1" }, 201); }
    return json({});
  });
  render(<LocaleProvider><SlotDialog authFetch={authFetch} date="2026-11-19" doctors={[{ id: "d1", name: "د. كريم" }]} moving={null} onClose={() => undefined} onDone={() => undefined} /></LocaleProvider>);
  return posts;
}

async function choose() {
  fireEvent.change(screen.getByTestId("patient-search"), { target: { value: "منى" } });
  fireEvent.click(await screen.findByTestId("patient-p1"));
  fireEvent.click(await screen.findByTestId("slot-2026-11-19T08:00:00.000Z"));
}

describe("the booking dialog's WhatsApp box", () => {
  test("it names the patient's number, and a tick is sent with the booking", async () => {
    const posts = dialog(none);
    await choose();
    const box = await screen.findByTestId("booking-whatsapp-consent");
    expect(box.closest("label")?.textContent).toBe("يوافق على استقبال رسائل العيادة على واتساب على الرقم +201001234567");
    fireEvent.click(box);
    fireEvent.click(screen.getByTestId("confirm-slot"));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ slotToken: "tok-1", patientId: "p1", whatsappConsent: true });
  });

  test("left unticked, the booking carries no consent", async () => {
    const posts = dialog(none);
    await choose();
    await screen.findByTestId("booking-whatsapp-consent");
    fireEvent.click(screen.getByTestId("confirm-slot"));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).not.toHaveProperty("whatsappConsent");
  });

  test("a patient who already consents is told so, and no box is offered", async () => {
    dialog(granted);
    await choose();
    expect((await screen.findByTestId("booking-whatsapp-consented")).textContent).toContain("موافق");
    expect(screen.queryByTestId("booking-whatsapp-consent")).toBeNull();
  });
});

describe("the patient's file", () => {
  test("it shows the source, who recorded it and the clinic time, and revokes only with a reason", async () => {
    const posts: Array<Record<string, unknown>> = [];
    const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
      if (path.endsWith("/revoke")) {
        posts.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return json({ ...granted, state: "WITHDRAWN", source: "DESK_REVOKED", reason: "طلب المريض", clinicTime: "2026-11-18 11:00" }, 201);
      }
      return json(granted);
    });
    render(<LocaleProvider><WhatsAppConsentPanel authFetch={authFetch} patientId="p1" canRevoke /></LocaleProvider>);
    expect((await screen.findByTestId("whatsapp-consent-recorded")).textContent).toBe("موافقة شفهية في الاستقبال · سجّلها سارة الاستقبال — 2026-11-18 10:00");
    fireEvent.click(screen.getByTestId("whatsapp-consent-revoke"));
    expect(screen.getByTestId("whatsapp-consent-confirm")).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByTestId("whatsapp-consent-reason"), { target: { value: "طلب المريض" } });
    fireEvent.click(screen.getByTestId("whatsapp-consent-confirm"));
    await waitFor(() => expect(screen.getByTestId("whatsapp-consent-state").textContent).toContain("أُوقفت"));
    expect(posts).toEqual([{ reason: "طلب المريض" }]);
    expect(screen.getByTestId("whatsapp-consent-recorded").textContent).toContain("أُلغيت في الاستقبال");
  });

  test("with no consent on file, «تسجيل موافقة شفهية» records it, refreshes the panel, and is then gone", async () => {
    const posts: string[] = [];
    const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") { posts.push(path); return json(granted, 201); }
      return json(none);
    });
    render(<LocaleProvider><WhatsAppConsentPanel authFetch={authFetch} patientId="p1" canRevoke /></LocaleProvider>);
    expect((await screen.findByTestId("whatsapp-consent-state")).textContent).toContain("لم تُسجَّل");
    fireEvent.click(screen.getByTestId("whatsapp-consent-record"));
    await waitFor(() => expect(screen.getByTestId("whatsapp-consent-state").textContent).toContain("موافق"));
    expect(posts).toEqual(["/api/patients/p1/whatsapp-consent"]);
    expect(screen.getByTestId("whatsapp-consent-recorded").textContent).toContain("سارة الاستقبال");
    expect(screen.queryByTestId("whatsapp-consent-record")).toBeNull();
    expect(screen.getByTestId("whatsapp-consent-revoke")).toBeTruthy();
  });

  test("reception without the write permission sees the consent but cannot revoke it", async () => {
    render(<LocaleProvider><WhatsAppConsentPanel authFetch={vi.fn(async () => json(granted))} patientId="p1" canRevoke={false} /></LocaleProvider>);
    await screen.findByTestId("whatsapp-consent-state");
    expect(screen.queryByTestId("whatsapp-consent-revoke")).toBeNull();
  });
});

// CHARTS-DESIGN §11 (R1), the screens: the doctor's specialty's record is a button and the rest sit under «سجلات أخرى», never for reception;
// a re-save asks for a reason before Save is offered; the card prints the latest 16 visits and counts the rest, and an empty record nothing.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";

let me: { role: string; membershipId: string; permissions: Record<string, string> } = { role: "DOCTOR", membershipId: "m1", permissions: { "visits.readContent": "full" } };
vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("../auth/session.tsx");
  const session = () => ({ me, authFetch: async () => new Response("{}") });
  return { ...actual, useSession: session, useOptionalSession: session };
});
const { RecordsMenu, splitRecords } = await import("../records/RecordsMenu.tsx");
const { PregnancyRecord } = await import("./PregnancyRecord.tsx");
const { AntenatalReport, CARD_ROWS } = await import("./AntenatalCard.tsx");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const state = { fundalHeightCm: 24, fetalHeartBpm: 148, fetalHeartNotHeard: false, fetalMovement: "PRESENT", urineProtein: "NEGATIVE", urineGlucose: "NEGATIVE", oedema: "NONE", notes: null, reason: null, recordedBy: "د. منى", recordedAt: "2026-06-01T09:00:00.000Z" };
const row = (n: number) => ({
  visitId: `v${n}`, appointmentId: `a${n}`, date: `2026-${String(1 + Math.floor(n / 28)).padStart(2, "0")}-${String(1 + (n % 28)).padStart(2, "0")}`, draft: false,
  gestationalAge: { totalDays: 70 + n * 7, weeks: 10 + n, days: 0 }, vitals: { weightKg: 60 + n, systolic: 110, diastolic: 70 }, current: state, trail: [state],
});
const episode = (rows: ReturnType<typeof row>[]) => ({
  episodeId: "e1", current: { lmp: "2026-01-01", edd: "2026-10-08", dating: "LMP", lmpEdd: null, scanDate: null, scanGestationalDays: null, gravida: 2, para: 1, abortions: 0,
    closed: false, outcome: null, outcomeOn: null, deliveryMode: null, reason: null, recordedBy: "د. منى", recordedAt: "2026-01-20T09:00:00.000Z" },
  trail: [], gestationalAgeToday: { totalDays: 140, weeks: 20, days: 0 }, advice: null, rows,
});
const record = (episodes: unknown[], currentVisit: unknown = null) => ({ patientId: "p1", sex: "FEMALE", today: "2026-05-21", episodes, currentVisit }) as never;

afterEach(() => { cleanup(); me = { role: "DOCTOR", membershipId: "m1", permissions: { "visits.readContent": "full" } }; });

describe("the records in the patient header", () => {
  test("the doctor's specialty's record is a button of its own; every other record is under «سجلات أخرى»", () => {
    expect(splitRecords(["OBGYN"])).toEqual({ own: ["pregnancy"], other: ["vaccinations"] });
    expect(splitRecords(["PAEDIATRICS"])).toEqual({ own: ["vaccinations"], other: ["pregnancy"] });
    expect(splitRecords([])).toEqual({ own: [], other: ["pregnancy", "vaccinations"] });
  });

  test("reception, holding no clinical read, sees no record at all and asks for nothing", async () => {
    me = { role: "RECEPTIONIST", membershipId: "m2", permissions: { "visits.readContent": "none" } };
    const authFetch = vi.fn(async () => json([]));
    render(<LocaleProvider><RecordsMenu authFetch={authFetch} patientId="p1" /></LocaleProvider>);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId("records-menu")).toBeNull();
    expect(authFetch).not.toHaveBeenCalled();
  });

  test("an obstetrician sees the pregnancy record as a button and vaccinations under «سجلات أخرى»", async () => {
    const authFetch = vi.fn(async (path: string) => (path === "/api/doctors" ? json([{ id: "d1", membershipId: "m1", specialties: ["OBGYN"] }]) : json({ fullNameAr: "منى" })));
    render(<LocaleProvider><RecordsMenu authFetch={authFetch} patientId="p1" /></LocaleProvider>);
    expect(await screen.findByTestId("record-pregnancy-open")).toBeTruthy();
    expect(screen.getByTestId("records-other").textContent).toContain("سجلات أخرى");
    expect(screen.getByTestId("records-other-list").contains(screen.queryByTestId("record-pregnancy-open"))).toBe(false);
  });
});

describe("the pregnancy record", () => {
  test("today's visit is added as a new row through its own visit, and a saved row asks for a reason before Save is offered", async () => {
    const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
    const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
      posts.push({ path, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return json(record([episode([row(1)])]));
    });
    const onVitals = vi.fn();
    render(<LocaleProvider><PregnancyRecord authFetch={authFetch} readOnly={false} record={record([episode([row(1)])], { visitId: "today", appointmentId: "a-today", date: "2026-05-21" })}
      vitals={{ weightKg: 70 }} onVitals={onVitals} onRecord={() => undefined} /></LocaleProvider>);
    fireEvent.click(screen.getByTestId("antenatal-toggle-new"));
    fireEvent.change(screen.getByTestId("antenatal-weightKg-new"), { target: { value: "71" } });
    expect(onVitals).toHaveBeenCalledWith({ weightKg: 71 });
    fireEvent.change(screen.getByTestId("antenatal-fundal-new"), { target: { value: "20" } });
    fireEvent.click(screen.getByTestId("antenatal-save-new"));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ path: "/api/patients/p1/pregnancy/antenatal", body: { episodeId: "e1", appointmentId: "a-today", fundalHeightCm: 20 } });

    fireEvent.click(screen.getByTestId("antenatal-toggle-v1"));
    expect((screen.getByTestId("antenatal-weightKg-v1") as HTMLInputElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("antenatal-fundal-v1"), { target: { value: "25" } });
    expect((screen.getByTestId("antenatal-save-v1") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("antenatal-reason-v1"), { target: { value: "Remeasured" } });
    fireEvent.click(screen.getByTestId("antenatal-save-v1"));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]?.body).toMatchObject({ visitId: "v1", fundalHeightCm: 25, reason: "Remeasured" });
  });
});

describe("the printed antenatal card", () => {
  test("it prints the latest 16 visits, oldest first, and says how many earlier ones are on the record", () => {
    render(<AntenatalReport record={record([episode(Array.from({ length: 20 }, (_, n) => row(n)))])} patientName="منى" clinic={null} logo={null} today="2026-05-21" />);
    const rows = screen.getAllByTestId("antenatal-card-row");
    expect(rows).toHaveLength(CARD_ROWS);
    expect(rows[0]?.textContent).toContain("14+0");
    expect(screen.getByTestId("antenatal-card-earlier").textContent).toContain("4");
    expect(screen.getByTestId("antenatal-card").getAttribute("data-empty")).toBeNull();
  });

  test("a record with no pregnancy is an empty sheet, so it never prints", () => {
    render(<AntenatalReport record={record([])} patientName="منى" clinic={null} logo={null} today="2026-05-21" />);
    expect(screen.getByTestId("antenatal-card").getAttribute("data-empty")).toBe("true");
    expect(screen.queryByTestId("antenatal-card-table")).toBeNull();
  });
});

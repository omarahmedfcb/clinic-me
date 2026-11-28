// QA 2026-11-28 P15: every CSV the web writes neutralises a text cell that would run as a formula; numbers stay numbers.
import { describe, expect, test } from "vitest";
import { errorReportCsv, type ImportReport } from "../features/patients/import/patient-import-api.ts";
import { scheduleToCsv, type SpreadsheetInput } from "../features/schedules/export-spreadsheet.ts";
import { spreadsheetText } from "./spreadsheet-text.ts";

const EVIL = '=HYPERLINK("http://evil.test","click")';
const t = (key: string) => key;

describe("CSV cells that would run as formulas", () => {
  test("the import error report writes a formula-like name as text, quoted as RFC 4180 needs", () => {
    const report = { create: [], skipped: [], errors: [{ row: 2, fullName: EVIL, reason: "FORMULA_IN_NAME" }, { row: 3, fullName: "@SUM(A1)", reason: "INVALID_PHONE" }] } as unknown as ImportReport;
    const lines = errorReportCsv(report, t as never).split("\r\n");
    expect(lines[1]).toBe(`2,"'=HYPERLINK(""http://evil.test"",""click"")",patientImport.outcome.error,patientImport.error.FORMULA_IN_NAME`);
    expect(lines[2]?.startsWith("3,'@SUM(A1),")).toBe(true);
  });

  test("the schedule export writes a formula-like doctor name and exception reason as text", () => {
    const labels = Object.fromEntries(["doctor", "clinic", "pattern", "validity", "from", "to", "daysOff", "weekly", "day", "breaks", "breakLabel", "exceptions", "date", "type", "scope", "clinicWide", "reason", "wholeDay", "generatedAt"].map((k) => [k, k]));
    const csv = scheduleToCsv({
      doctorName: "+1+1", clinicName: "Nile", weekdayNames: [], labels, generatedAt: new Date("2026-11-28T10:00:00Z"),
      pattern: { startTime: "09:00", endTime: "17:00", validFrom: "2026-01-01", validTo: null, daysOff: [] },
      templates: [], exceptions: [{ date: "2026-12-01", type: "BLOCKED", doctorId: "d1", startTime: null, endTime: null, reason: "-cmd" }],
    } as unknown as SpreadsheetInput);
    expect(csv).toContain("doctor,'+1+1\r\n");
    expect(csv).toContain(",'-cmd\r\n");
    expect(csv).toContain("from,09:00,to,17:00");
  });

  test("a dash bullet, a dash and then a space, is written as it is (ruled on #327, 2026-11-28)", () => {
    expect(spreadsheetText("- after meals")).toBe("- after meals");
    expect(spreadsheetText("-1+2")).toBe("'-1+2");
  });
});

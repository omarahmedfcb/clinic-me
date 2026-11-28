// PATIENT-IMPORT-DESIGN §3-5, the pure half: the sheet read by its headers, each row checked, and the rows sorted into
// create, skip and error before anything is written.
import { classify, EXAMPLE_ROW, HEADERS, MAX_IMPORT_ROWS, parseRow, readBirth, readSheet } from "./import-rows.ts";

const TODAY = "2026-11-27";
const HEADER = Object.values(HEADERS);
type Cell = string | number | Date | null;
const sheet = (...rows: Cell[][]) => [HEADER, ...rows];
const parsedOf = (rows: Cell[][]) => {
  const read = readSheet(sheet(...rows));
  if ("refused" in read) throw new Error(JSON.stringify(read.refused));
  return read.rows.map(({ row, cells }) => ({ row, ...parseRow(row, cells, "EG", TODAY) }));
};
const run = (rows: Cell[][], existing: [string, string][] = [], taken: number[] = []) =>
  classify(parsedOf(rows) as Parameters<typeof classify>[0], existing.map(([phoneE164, fullName]) => ({ phoneE164, fullName })), new Set(taken));

describe("reading the sheet", () => {
  test("finds the columns by their headers in any order, and numbers rows as the spreadsheet does", () => {
    const read = readSheet([[HEADERS.phone, HEADERS.name], ["01012345678", "سارة محمود"]]);
    expect("rows" in read && read.rows[0]).toMatchObject({ row: 2, cells: { name: "سارة محمود", phone: "01012345678", gender: null } });
  });

  test("refuses a file missing a required header, naming it", () => {
    expect(readSheet([[HEADERS.name, HEADERS.gender], ["سارة", "أنثى"]])).toEqual({ refused: { refused: "MISSING_HEADERS", missing: [HEADERS.phone] } });
  });

  test("drops the template's example row and blank rows", () => {
    const read = readSheet(sheet([...EXAMPLE_ROW], [null, null], ["سارة محمود", "01012345678"]));
    expect("rows" in read && read.rows.map((r) => r.row)).toEqual([4]);
  });

  test(`refuses ${MAX_IMPORT_ROWS + 1} rows whole, and takes ${MAX_IMPORT_ROWS}`, () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => [`مريض ${i}`, `0101${String(i).padStart(7, "0")}`]);
    expect(readSheet(sheet(...rows(MAX_IMPORT_ROWS + 1)))).toEqual({ refused: { refused: "TOO_MANY_ROWS", rows: 5001 } });
    const read = readSheet(sheet(...rows(MAX_IMPORT_ROWS)));
    expect("rows" in read && read.rows).toHaveLength(5000);
  });
});

describe("checking each row", () => {
  test("a bad phone is an error naming its row, and an empty one too", () => {
    const result = run([["سارة محمود", "12345"], ["علي حسن", ""], ["منى سعيد", "01012345678"]]);
    expect(result.errors).toEqual([
      { row: 2, fullName: "سارة محمود", reason: "INVALID_PHONE" },
      { row: 3, fullName: "علي حسن", reason: "MISSING_PHONE" },
    ]);
    expect(result.create.map((r) => r.phoneE164)).toEqual(["+201012345678"]);
  });

  test("Arabic-Indic digits in the phone, the date and the file number read as their Latin digits", () => {
    const [row] = run([["سارة محمود", "٠١٠١٢٣٤٥٦٧٨", "أنثى", "١٥/٠٣/١٩٨٥", "١٠٢٤"]]).create;
    expect(row).toMatchObject({ phoneE164: "+201012345678", gender: "FEMALE", dateOfBirth: "1985-03-15", fileNumber: 1024 });
  });

  test("a name or a note that would run as a spreadsheet formula is refused; a phone in +20 form is not (QA 2026-11-28 P15)", () => {
    const result = run([
      ['=HYPERLINK("http://evil.test","click")', "01012345678"],
      ["@SUM(A1)", "01012345679"],
      ["منى سعيد", "01012345670", "", "", "", "-2+3"],
      ["علي حسن", "+20 101 234 5671", "", "", "", "ملف قديم"],
    ]);
    expect(result.errors.map((e) => `${e.row}:${e.reason}`)).toEqual(["2:FORMULA_IN_NAME", "3:FORMULA_IN_NAME", "4:FORMULA_IN_NOTES"]);
    expect(result.create.map((r) => r.phoneE164)).toEqual(["+201012345671"]);
  });

  test("a note that is a dash bullet, a dash and then a space, is a note and not a formula (ruled on #327, 2026-11-28)", () => {
    const result = run([["منى سعيد", "01012345670", "", "", "", "- حساسية من البنسلين"]]);
    expect(result.errors).toEqual([]);
    expect(result.create[0]?.notes).toBe("- حساسية من البنسلين");
  });

  test("a phone Excel stored as a number, its leading zero lost, still reads", () => {
    expect(run([["سارة محمود", 1012345678]]).create[0]?.phoneE164).toBe("+201012345678");
  });

  test("a missing name, an unknown gender, an unreadable or future birth date and a non-whole file number are errors", () => {
    const result = run([["", "01012345678"], ["علي حسن", "01012345679", "طفل"], ["منى", "01012345670", "", "31/02/1990"],
      ["هالة", "01012345671", "", "01/01/2030"], ["كريم", "01012345672", "", "", "A-12"]]);
    expect(result.errors.map((e) => `${e.row}:${e.reason}`)).toEqual(["2:MISSING_NAME", "3:INVALID_GENDER", "4:INVALID_BIRTH", "5:INVALID_BIRTH", "6:INVALID_FILE_NUMBER"]);
  });

  test("an age gives a birth date marked estimated; a written date is not (ruled 2026-11-28)", () => {
    const [aged, dated] = run([["منى", "01012345670", "", "40"], ["هالة", "01012345671", "", "15/03/1985"]]).create;
    expect(aged).toMatchObject({ dateOfBirth: "1986-01-01", dateOfBirthEstimated: true });
    expect(dated).toMatchObject({ dateOfBirth: "1985-03-15", dateOfBirthEstimated: false });
  });

  test("an age becomes 1 January of the birth year; a date cell is kept as its date", () => {
    expect(readBirth("40", TODAY)).toBe("1986-01-01");
    expect(readBirth(new Date("1990-06-02T00:00:00Z"), TODAY)).toBe("1990-06-02");
    expect(readBirth("1990-06-02", TODAY)).toBe("1990-06-02");
    expect(readBirth("121", TODAY)).toBeUndefined();
  });

  test("the name and the notes are kept as written, byte for byte", () => {
    const [row] = run([["  عبد  الرحمن  ", "01012345678", "", "", "", "يحضر  مع والدته\n"]]).create;
    expect(row?.fullName).toBe("عبد  الرحمن");
    expect(row?.notes).toBe("يحضر  مع والدته\n");
  });
});

describe("duplicates", () => {
  test("an existing patient with the same normalised phone and the same normalised name skips the row (ruled 2026-11-28)", () => {
    const result = run([["أحمد  علي", "+20 101 234 5678"]], [["+201012345678", "احمد  علي"]]);
    expect(result.skipped).toEqual([{ row: 2, fullName: "أحمد  علي", reason: "EXISTING_PATIENT" }]);
    expect(result.create).toEqual([]);
  });

  test("a different name on a known phone joins that household as OTHER, not SELF (ruled 2026-11-28)", () => {
    const result = run([["يوسف سعيد", "01012345678"], ["مريم سعيد", "01012345678"]], [["+201012345678", "منى سعيد"]]);
    expect(result.skipped).toEqual([]);
    expect(result.create.map((r) => `${r.row}:${r.relationship}`)).toEqual(["2:OTHER", "3:OTHER"]);
  });

  test("the same phone and the same name twice in the file skips the later row, naming the earlier", () => {
    const result = run([["أحمد علي", "01012345678"], ["احمد علي", "01012345678"]]);
    expect(result.create.map((r) => r.row)).toEqual([2]);
    expect(result.skipped).toEqual([{ row: 3, fullName: "احمد علي", reason: "REPEATED_ROW", sameAsRow: 2 }]);
  });

  test("the same phone with a different name is a household: both created, the first as SELF", () => {
    const result = run([["منى سعيد", "01012345678"], ["يوسف سعيد", "01012345678"]]);
    expect(result.create.map((r) => `${r.row}:${r.relationship}`)).toEqual(["2:SELF", "3:OTHER"]);
  });
});

describe("the old file number", () => {
  test("is kept where it fits; a taken or repeated number is not, and the row says why", () => {
    const result = run([["منى", "01012345670", "", "", "7"], ["هالة", "01012345671", "", "", "8"], ["كريم", "01012345672", "", "", "8"]], [], [7]);
    expect(result.create.map((r) => [r.fileNumber, r.fileNumberNote])).toEqual([[null, "FILE_NUMBER_TAKEN"], [8, null], [null, "FILE_NUMBER_REPEATED"]]);
  });
});

// The restore drill checks every stored file against the restored archives, so every column that names one must be on its list.
// A text column that looks like a file and is classed neither as one nor as not one fails here, before the drill refuses it.
import { Client } from "pg";

type Columns = { FILE_COLUMNS: readonly string[]; NOT_FILE_COLUMNS: readonly string[]; LOOKS_LIKE_A_FILE_SQL: string; unlistedColumns: (candidates: string[]) => string[] };
const ownerUrl = (): string => process.env["TEST_OBSERVER_URL"] ?? process.env["DATABASE_URL"] ?? "";

describe("the restore drill's list of file columns", () => {
  let client: Client;
  let columns: Columns;
  let candidates: string[];

  beforeAll(async () => {
    columns = (await import("../../../../scripts/backup/file-columns.mjs")) as Columns;
    client = new Client({ connectionString: ownerUrl() });
    await client.connect();
    candidates = (await client.query<{ col: string }>(columns.LOOKS_LIKE_A_FILE_SQL)).rows.map((row) => row.col);
  });

  afterAll(async () => { await client.end(); });

  test("every text column that looks like a stored file is listed, as a file or as not one", () => {
    expect(candidates.length).toBeGreaterThan(columns.FILE_COLUMNS.length);
    expect(columns.unlistedColumns(candidates)).toEqual([]);
  });

  test("attendance's enrolled face and both selfies are files the drill checks", () => {
    expect(columns.FILE_COLUMNS).toEqual(expect.arrayContaining(["staff_members.face_photo_key", "attendance_sessions.in_selfie_key", "attendance_sessions.out_selfie_key"]));
  });

  test("nothing on either list is stale: each entry is a column the schema still has", () => {
    expect([...columns.FILE_COLUMNS, ...columns.NOT_FILE_COLUMNS].filter((col) => !candidates.includes(col))).toEqual([]);
  });
});

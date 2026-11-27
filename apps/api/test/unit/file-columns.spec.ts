// The drill's refusal: run against a database with a file-looking column on neither list, it names the column and stops.
type Columns = { FILE_COLUMNS: readonly string[]; fileColumnsOrRefusal: (candidates: string[]) => { columns: string[] } | { refused: string } };

describe("the restore drill refuses a column it has not been told about", () => {
  let columns: Columns;
  beforeAll(async () => { columns = (await import("../../../../scripts/backup/file-columns.mjs")) as Columns; });

  test("a database holding only listed columns gives the file columns, in their table order", () => {
    expect(columns.fileColumnsOrRefusal(["attachments.file_name", ...columns.FILE_COLUMNS])).toEqual({ columns: [...columns.FILE_COLUMNS] });
  });

  test("an unlisted file-looking column is refused by name, not skipped", () => {
    const result = columns.fileColumnsOrRefusal([...columns.FILE_COLUMNS, "x_rays.film_key"]);
    expect(result).toEqual({ refused: expect.stringContaining("x_rays.film_key") });
  });
});

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// prisma migrate deploy sends a fully parseable file one statement per transaction, so a migration binds its actor for
// the session (`false`) and clears it afterwards; a transaction-local top-level binding reaches nothing (SCHEMA-DECISIONS D48).
const MIGRATIONS = path.join(__dirname, "..", "..", "prisma", "migrations");
const BINDING = /^\s*SELECT\s+set_config\('app\.current_actor_id',\s*(.+?),\s*(true|false)\)/i;

function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) =>
      readdirSync(path.join(MIGRATIONS, entry.name))
        .filter((file) => file.endsWith(".sql"))
        .map((file) => path.join(entry.name, file)),
    );
}

function topLevelBindings(file: string): Array<{ line: number; value: string; local: boolean }> {
  return readFileSync(path.join(MIGRATIONS, file), "utf8")
    .split("\n")
    .flatMap((text, index) => {
      const match = BINDING.exec(text);
      return match === null ? [] : [{ line: index + 1, value: (match[1] ?? "").trim(), local: match[2]?.toLowerCase() === "true" }];
    });
}

describe("a migration binds its actor so that every audited statement sees it", () => {
  test("the guard reads the migrations that bind an actor", () => {
    expect(migrationFiles().filter((file) => topLevelBindings(file).length > 0).length).toBeGreaterThanOrEqual(20);
  });

  test("no top-level binding is transaction-local", () => {
    const local = migrationFiles().flatMap((file) =>
      topLevelBindings(file).filter((binding) => binding.local).map((binding) => `${file}:${binding.line}`),
    );
    expect(local).toEqual([]);
  });

  test("every session binding is cleared before the file ends", () => {
    const unclosed = migrationFiles().filter((file) => {
      const bindings = topLevelBindings(file);
      return bindings.length > 0 && bindings.at(-1)?.value !== "''";
    });
    expect(unclosed).toEqual([]);
  });
});

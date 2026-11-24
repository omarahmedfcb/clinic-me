import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

// Every literal @default in schema.prisma must equal the migrated column's real default.
// A migration changing a default leaves the schema silently wrong; account_status did exactly that.

const SCHEMA_PATH = path.resolve(__dirname, "..", "..", "prisma", "schema.prisma");

interface LiteralDefault {
  where: string;
  table: string;
  column: string;
  expected: string;
}

function superuserUrl(): string {
  const url = process.env["DATABASE_URL"];
  if (!url) throw new Error("DATABASE_URL must be set (see setup-env.ts)");
  return url;
}

/** The schema's literal for comparison, or null for a function default such as now(). */
function schemaLiteral(raw: string, where: string): string | null {
  if (raw.includes("(")) return null;
  const quoted = raw.match(/^"((?:[^"\\]|\\.)*)"$/);
  if (quoted) return quoted[1]!.replace(/\\(.)/g, "$1");
  if (/^-?\d+(\.\d+)?$/.test(raw) || raw === "true" || raw === "false") return raw;
  if (raw === "[]") return "{}";
  const integers = raw.match(/^\[(-?\d+(?:,\s*-?\d+)*)\]$/);
  if (integers) return `{${integers[1]!.split(",").map((n) => n.trim()).join(",")}}`;
  if (/^[A-Z][A-Z0-9_]*$/.test(raw)) return raw;
  throw new Error(`${where} has @default(${raw}), a shape this spec cannot compare. Teach it, do not skip it.`);
}

/** Postgres's column_default with its cast and quoting removed. */
function databaseLiteral(columnDefault: string | null): string | null {
  if (columnDefault === null) return null;
  if (/^ARRAY\[\]::/.test(columnDefault)) return "{}";
  const quoted = columnDefault.match(/^'((?:[^']|'')*)'::[^']+$/);
  if (quoted) return quoted[1]!.replace(/''/g, "'");
  return columnDefault;
}

function literalDefaults(schema: string): LiteralDefault[] {
  const found: LiteralDefault[] = [];
  for (const model of schema.matchAll(/^model (\w+) \{$([\s\S]*?)^\}$/gm)) {
    const [, name, body] = model as unknown as [string, string, string];
    const table = body.match(/@@map\("([^"]+)"\)/)?.[1] ?? name;
    for (const line of body.split("\n")) {
      const field = line.match(/^\s*(\w+)\s+\S+.*@default\((.*?)\)(?:\s|$)/);
      if (!field) continue;
      const [, fieldName, raw] = field as unknown as [string, string, string];
      const where = `${name}.${fieldName}`;
      const expected = schemaLiteral(raw, where);
      if (expected === null) continue;
      const column = line.match(/@map\("([^"]+)"\)/)?.[1] ?? fieldName;
      found.push({ where, table, column, expected });
    }
  }
  return found;
}

describe("schema.prisma literal defaults match the database", () => {
  let client: Client;
  let actual: Map<string, string | null>;
  const defaults = literalDefaults(readFileSync(SCHEMA_PATH, "utf8"));

  beforeAll(async () => {
    client = new Client({ connectionString: superuserUrl() });
    await client.connect();
    const { rows } = await client.query<{ table_name: string; column_name: string; column_default: string | null }>(
      `SELECT table_name, column_name, column_default
         FROM information_schema.columns
        WHERE table_schema = 'public'`,
    );
    actual = new Map(rows.map((row) => [`${row.table_name}.${row.column_name}`, row.column_default]));
  });

  afterAll(async () => {
    await client?.end();
  });

  test("the schema has literal defaults to check, so an empty list cannot pass", () => {
    expect(defaults.length).toBeGreaterThan(50);
  });

  test("every literal default equals the column's real default", () => {
    const drift = defaults
      .map(({ where, table, column, expected }) => {
        const key = `${table}.${column}`;
        if (!actual.has(key)) return { where, column: key, schema: expected, database: "<no such column>" };
        const database = databaseLiteral(actual.get(key)!);
        return database === expected ? null : { where, column: key, schema: expected, database };
      })
      .filter((entry) => entry !== null);
    expect(drift).toEqual([]);
  });
});

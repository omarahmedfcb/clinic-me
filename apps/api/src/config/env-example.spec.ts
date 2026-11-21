import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { REQUIRED_SERVER_ENV, S3_SERVER_ENV, SERVER_ENV } from "./server-env.ts";

/**
 * The three copies of "what this API reads from its environment" agree: the code, `SERVER_ENV`, and `.env.example`.
 *
 * Founder's ruling, 2026-11-21: `.env.example` had fallen 28 variables behind the code (every WhatsApp and OpenAI setting,
 * CORS_ORIGINS, TRUST_PROXY among them), which is how a server is stood up missing half its configuration. The list is the
 * authority; this fails, naming each name, when the code reads one the list lacks, the list keeps one nothing reads, or the
 * example file and the list differ. Reads are found in every form the code uses: `env["X"]`, `process.env.X` and
 * `process.env["X"]`, a `*_VARIABLE = "X"` constant, `requireEnv("X")`, and a name map in a file that indexes `env[...]`.
 */
const API = path.resolve(__dirname, "..", "..");
const NAME = String.raw`([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|PORT)`;
const DIRECT = [
  String.raw`\benv\[\s*"${NAME}"\s*\]`,
  String.raw`process\.env\.${NAME}\b`,
  String.raw`process\.env\[\s*"${NAME}"\s*\]`,
  String.raw`_VARIABLE\s*=\s*"${NAME}"`,
  String.raw`\b(?:envFlag|requireEnv)\(\s*"${NAME}"`,
].map((source) => new RegExp(source, "g"));
const INDEXED = /\benv\[[A-Za-z_.]+(\[[A-Za-z_.]+\])?\]|process\.env\[name\]/;
const MAPPED = new RegExp(String.raw`:\s*"${NAME}"`, "g");
const SELF = path.join("src", "config");

function codeFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).flatMap((entry) => {
    const full = path.join(directory, entry);
    if (entry === "generated" || entry === "node_modules") return [];
    if (statSync(full).isDirectory()) return codeFiles(full);
    return /\.(ts|mts|mjs|js|cjs)$/.test(entry) ? [full] : [];
  });
}

function namesReadByTheCode(): Map<string, string> {
  const files = [...["src", "scripts", "prisma", "test"].flatMap((dir) => codeFiles(path.join(API, dir))),
    ...["prisma.config.ts", "jest.config.js"].map((file) => path.join(API, file)).filter(existsSync)];
  const found = new Map<string, string>();
  for (const file of files) {
    const relative = path.relative(API, file);
    if (relative.startsWith(SELF) && /server-env|env-example/.test(relative)) continue;
    const text = readFileSync(file, "utf8");
    const add = (name: string | undefined) => { if (name !== undefined && !found.has(name)) found.set(name, relative); };
    for (const pattern of DIRECT) for (const match of text.matchAll(pattern)) add(match[1]);
    if (INDEXED.test(text)) for (const match of text.matchAll(MAPPED)) add(match[1]);
  }
  return found;
}

const namesInExample = (): string[] =>
  [...readFileSync(path.join(API, ".env.example"), "utf8").matchAll(/^#?\s?([A-Z][A-Z0-9_]+)=/gm)].map((match) => match[1]!);

describe(".env.example, SERVER_ENV and the code agree", () => {
  const listed = new Set(SERVER_ENV.map((variable) => variable.name));

  test("SERVER_ENV names each variable once", () => {
    expect(SERVER_ENV.length).toBe(listed.size);
  });

  test("every variable the code reads is in SERVER_ENV", () => {
    const missing = [...namesReadByTheCode()].filter(([name]) => !listed.has(name)).map(([name, file]) => `${name} (read in ${file})`);
    expect(missing).toEqual([]);
  });

  test("every variable in SERVER_ENV is read somewhere in the code", () => {
    const read = namesReadByTheCode();
    expect([...listed].filter((name) => !read.has(name))).toEqual([]);
  });

  test(".env.example carries exactly SERVER_ENV, no more and no fewer", () => {
    const example = new Set(namesInExample());
    expect({ missingFromExample: [...listed].filter((name) => !example.has(name)).sort(), notInList: [...example].filter((name) => !listed.has(name)).sort() })
      .toEqual({ missingFromExample: [], notInList: [] });
  });

  test("the boot-time and S3 lists are subsets of it, with the boot-time ones marked required", () => {
    for (const { name } of REQUIRED_SERVER_ENV) expect(SERVER_ENV.find((variable) => variable.name === name)?.use).toBe("required");
    for (const name of S3_SERVER_ENV) expect(listed.has(name)).toBe(true);
  });
});

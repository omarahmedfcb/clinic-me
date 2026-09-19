// The checks a release cannot go out without. Pilot-readiness 4d.
// Run it before deploying: `npm run release:gate` (docs/SERVER-SETUP.md §11).

import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API = path.join(ROOT, "apps", "api");

/**
 * Each gate is a command and the sentence a reader needs when it fails.
 *
 * **The clinical sweep is first**, because it is the one whose failure means patient data is on a
 * wire it should not be on; the rest are configuration faults that stop the service rather than
 * expose it. `clinical-leak-guard` writes real clinical content, proves a doctor can reach it, and
 * then sweeps every reception-facing endpoint for it as raw response text.
 */
const GATES = [
  {
    name: "clinical leak sweep",
    why: "A reception-facing endpoint returned clinical content. This release must not ship.",
    command: "npx",
    args: ["jest", "--selectProjects", "integration", "--runInBand", "--testPathPatterns", "clinical-leak-guard"],
    cwd: API,
    // npx is a .cmd on Windows and needs a shell; node does not, and passing its own path through
    // one breaks as soon as that path has a space in it.
    shell: true,
  },
  {
    name: "server compose configuration",
    why: "docker-compose.server.yml is missing a variable the API reads, so the container would " +
      "start and then refuse — or worse, start without it.",
    command: process.execPath,
    args: [path.join(ROOT, "scripts", "check-server-compose.mjs")],
    cwd: ROOT,
    shell: false,
  },
  {
    name: "server environment list",
    why: "The list of variables a server must carry no longer matches what the code reads.",
    command: "npx",
    args: ["jest", "--selectProjects", "unit", "--testPathPatterns", "server-env"],
    cwd: API,
    shell: true,
  },
];

const rule = "─".repeat(72);
console.log(`\n${rule}\n  RELEASE GATE\n${rule}`);

for (const gate of GATES) {
  process.stdout.write(`\n  ${gate.name} … `);
  try {
    execFileSync(gate.command, gate.args, { cwd: gate.cwd, stdio: "pipe", shell: gate.shell });
    console.log("pass");
  } catch (error) {
    console.log("FAIL\n");
    // The tool's own output, because "it failed" is not actionable and the endpoint that leaked is
    // named in it.
    process.stdout.write(String(error.stdout ?? ""));
    process.stderr.write(String(error.stderr ?? ""));
    console.error(`\n${rule}\n  REFUSED: ${gate.name}\n\n  ${gate.why}\n${rule}\n`);
    process.exit(1);
  }
}

console.log(`\n${rule}\n  All gates passed. This build may be deployed.\n${rule}\n`);

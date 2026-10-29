// Runs the integration suite with the interim branch fill made strict (test/integration/strict-branch-fill.ts),
// so any write that names no branch fails now instead of on the server after branches step 4b stage 5.
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const child = spawn("npx", ["jest", "--selectProjects", "integration", "--runInBand", ...process.argv.slice(2)], {
  cwd: apiDir,
  env: { ...process.env, STRICT_BRANCH_FILL: "1" },
  stdio: "inherit",
  shell: process.platform === "win32",
});
child.on("exit", (code) => process.exit(code ?? 1));

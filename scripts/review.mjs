// The only build the founder reviews: pull-check, install, migrate, seed, build, serve, print URL.
// Targets clinic_os_review, never the dev database, and refuses on a dirty tree or a stale develop.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { waitForHealth } from "./wait-for-health.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API = path.join(ROOT, "apps", "api");
const WEB = path.join(ROOT, "apps", "web");

const REVIEW_DB = "clinic_os_review";
const PORT_API = 3100;
const PORT_WEB = 4173;

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: "utf8", stdio: "pipe", ...opts }).trim();
const step = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", ...opts });

function refuse(what, detail) {
  console.error(`\n  REFUSED: ${what}\n\n${detail}\n`);
  process.exit(1);
}

// `--pr <n>` reviews that pull request's head instead of develop. Same gates, minus the two that
// are about develop being current — a PR head is not expected to be, and often must not be.
const prFlag = process.argv.indexOf("--pr");
const prNumber = prFlag === -1 ? null : process.argv[prFlag + 1];
if (prFlag !== -1 && (prNumber === undefined || !/^\d+$/.test(prNumber))) {
  refuse("--pr needs a pull request number", "For example: npm run preview -- --pr 72");
}

// `--reseed` drops the review database so the seed runs again. Without it the script seeds only an
// empty database, which is how a build of today's code was once reviewed against last week's data:
// PR 7i stopped seeding a dual membership and the review database went on holding one.
const reseed = process.argv.includes("--reseed");

// --- gates -------------------------------------------------------------------------------------
// Checked before the checkout, not after: `gh pr checkout` on a dirty tree can carry uncommitted
// work onto another branch, which is a worse outcome than the refusal.
const dirty = run("git", ["status", "--porcelain"], { cwd: ROOT });
if (dirty !== "") {
  refuse(
    "the working tree is dirty",
    `A review build must correspond to a commit, or feedback cannot be traced to code anyone\n` +
      `else can check out. Uncommitted:\n\n${dirty}\n\nCommit or stash, then run this again.`,
  );
}

step("git", ["fetch", "origin", "--quiet"], { cwd: ROOT });

if (prNumber !== null) {
  console.log(`\n  Checking out pull request #${prNumber}.\n`);
  step("gh", ["pr", "checkout", prNumber], { cwd: ROOT, shell: true });
} else {
  const branch = run("git", ["branch", "--show-current"], { cwd: ROOT });
  if (branch !== "develop") {
    refuse(
      `on branch '${branch}', not develop`,
      "This command reviews develop. `git checkout develop`, or pass --pr <n> to review a\npull request's head.",
    );
  }

  const behind = run("git", ["rev-list", "--count", "HEAD..origin/develop"], { cwd: ROOT });
  if (behind !== "0") {
    refuse(
      `develop is ${behind} commit(s) behind origin`,
      "This is the stale-build trap the command exists to prevent. `git pull`, then run this again.",
    );
  }
}

// --- connection strings ------------------------------------------------------------------------
const envFile = path.join(API, ".env");
if (!existsSync(envFile)) refuse("apps/api/.env is missing", "See docs/SETUP.md §3.");
const env = readFileSync(envFile, "utf8");

const read = (key) => new RegExp(`^${key}\\s*=\\s*"?([^"\\r\\n]+)"?`, "m").exec(env)?.[1];

const superUrl = read("DATABASE_URL");
const appUrl = read("APP_DATABASE_URL");
if (superUrl === undefined || appUrl === undefined) {
  refuse("DATABASE_URL or APP_DATABASE_URL is not set in apps/api/.env", "See docs/SETUP.md §3.");
}

// Swap only the database name, so the review stack reuses the same host, roles and passwords.
const toReview = (url) => url.replace(/\/[^/?]+(\?|$)/, `/${REVIEW_DB}$1`);
const reviewSuper = toReview(superUrl);
const reviewApp = toReview(appUrl);
const adminUrl = superUrl.replace(/\/[^/?]+(\?|$)/, "/postgres$1");

console.log(`\n  develop is current. Review target: ${REVIEW_DB}\n`);

// --- install -----------------------------------------------------------------------------------
step("npm", ["ci"], { cwd: API, shell: true });
step("npm", ["ci"], { cwd: WEB, shell: true });

// --- the review database -----------------------------------------------------------------------
// Created if absent. Nothing else in the project migrates it, which is how it was once found two
// migrations behind -- every transfers screen would have failed at the database, looking like a UI bug.
const pgEval = (script, ...args) =>
  run(process.execPath, ["-e", script, ...args], { cwd: API });

const exists = pgEval(
  `const {Client}=require("pg");const c=new Client({connectionString:process.argv[1]});` +
    `c.connect().then(()=>c.query("select 1 from pg_database where datname=$1",[process.argv[2]]))` +
    `.then(r=>{process.stdout.write(r.rowCount?"yes":"no");return c.end()})` +
    `.catch(e=>{process.stdout.write("ERR:"+e.message);process.exit(0)})`,
  adminUrl,
  REVIEW_DB,
);
if (exists.startsWith("ERR:")) refuse("could not reach Postgres", exists.slice(4));

if (reseed && exists === "yes") {
  console.log(`  --reseed: dropping ${REVIEW_DB}.\n`);
  // Existing sessions are terminated first: a previous review stack holds connections, and
  // PostgreSQL refuses to drop a database anything is still attached to.
  pgEval(
    `const {Client}=require("pg");const c=new Client({connectionString:process.argv[1]});` +
      `c.connect()` +
      `.then(()=>c.query("select pg_terminate_backend(pid) from pg_stat_activity where datname=$1",[process.argv[2]]))` +
      `.then(()=>c.query('DROP DATABASE IF EXISTS "'+process.argv[2]+'"'))` +
      `.then(()=>c.end())`,
    adminUrl,
    REVIEW_DB,
  );
}

if (reseed || exists === "no") {
  console.log(`  Creating ${REVIEW_DB}.\n`);
  pgEval(
    `const {Client}=require("pg");const c=new Client({connectionString:process.argv[1]});` +
      `c.connect().then(()=>c.query('CREATE DATABASE "'+process.argv[2]+'"')).then(()=>c.end())`,
    adminUrl,
    REVIEW_DB,
  );
}

step("npx", ["prisma", "migrate", "deploy"], {
  cwd: API,
  shell: true,
  env: { ...process.env, DATABASE_URL: reviewSuper },
});
step("npm", ["run", "prisma:generate"], { cwd: API, shell: true });

// --- seed if empty -----------------------------------------------------------------------------
const tenants = pgEval(
  `const {Client}=require("pg");const c=new Client({connectionString:process.argv[1]});` +
    `c.connect().then(()=>c.query("select count(*)::int n from tenants"))` +
    `.then(r=>{process.stdout.write(String(r.rows[0].n));return c.end()})` +
    `.catch(e=>{process.stdout.write("ERR:"+e.message);process.exit(0)})`,
  reviewApp,
);
if (tenants.startsWith("ERR:")) {
  refuse(
    `could not reach ${REVIEW_DB} as clinic_os_app`,
    `${tenants.slice(4)}\n\nOn a database whose volume was recreated the app role has no password.\n` +
      "docs/SETUP.md §6 has the ALTER ROLE command.",
  );
}
if (Number(tenants) === 0) {
  console.log("\n  Review database is empty. Seeding.\n");
  // **R3, and it is a review convenience rather than a product rule.** The seed is deterministic
  // from a reference instant it is given (CLAUDE.md), and the pinned default puts "today's"
  // appointments on a day in the past — which is correct for a fixture and useless for a review
  // build, where the founder opens the queue expecting to see today. The build day is passed in
  // explicitly here; nothing in the seed reads the clock.
  const today = new Date().toISOString().slice(0, 10);
  console.log(`  R3: seeding today's appointments on ${today} (seed-only).\n`);
  step("npm", ["run", "seed"], {
    cwd: API,
    shell: true,
    env: {
      ...process.env,
      DATABASE_URL: reviewSuper,
      APP_DATABASE_URL: reviewApp,
      SEED_REFERENCE_DATE: today,
    },
  });
} else {
  console.log(`\n  Review database holds ${tenants} tenant(s). Not seeding.\n`);
}

// --- build -------------------------------------------------------------------------------------
const commit = run("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT });
const builtAt = new Date().toISOString();
// Read after any checkout, so --pr reports the branch actually built rather than the one started on.
const builtBranch = run("git", ["branch", "--show-current"], { cwd: ROOT });

step("npm", ["run", "build"], { cwd: API, shell: true });
step("npm", ["run", "build"], {
  cwd: WEB,
  shell: true,
  env: {
    ...process.env,
    VITE_BUILD_COMMIT: commit,
    VITE_BUILD_TIME: builtAt,
    VITE_BUILD_BRANCH: builtBranch,
  },
});

// --- serve -------------------------------------------------------------------------------------
// Outside the repository, per CLAUDE.md: a storage root inside it gets committed by a later `git add -A`.
const attachments = path.resolve(ROOT, "..", "clinic-os-review-attachments");
if (!existsSync(attachments)) mkdirSync(attachments, { recursive: true });

// -r dotenv/config because dist/main.js does not load .env itself. The explicit env wins over it,
// since dotenv never overwrites a variable already set.
const api = spawn(process.execPath, ["-r", "dotenv/config", path.join(API, "dist", "main.js")], {
  cwd: API,
  stdio: "inherit",
  env: {
    ...process.env,
    APP_DATABASE_URL: reviewApp,
    DATABASE_URL: reviewSuper,
    PORT: String(PORT_API),
    ATTACHMENTS_STORAGE_ROOT: attachments,
  },
});

const web = spawn("npx", ["vite", "preview", "--port", String(PORT_WEB), "--strictPort"], {
  cwd: WEB,
  stdio: "inherit",
  shell: true,
  env: { ...process.env, VITE_API_TARGET: `http://localhost:${PORT_API}` },
});

const shutdown = () => {
  api.kill();
  web.kill();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// Waited for, never assumed. This was a fixed 2.5s timer until 2026-09-09, and a cold API takes
// longer, so READY printed over a stack that answered every request with a connection refused.
const unhealthy = await waitForHealth({
  url: `http://localhost:${PORT_API}/health`,
  isAlive: () => api.exitCode === null && api.signalCode === null,
});
if (unhealthy !== null) {
  api.kill();
  web.kill();
  refuse(
    "the API never became healthy",
    `${unhealthy}\n\nThe web build is fine; nothing behind it is answering. The API's own output is\n` +
      "above this line -- a failed migration or a bad APP_DATABASE_URL is the usual cause.",
  );
}

{
  const rule = "─".repeat(72);
  console.log(
    `\n${rule}\n  REVIEW BUILD READY\n\n      http://localhost:${PORT_WEB}\n\n` +
      `  branch ${builtBranch}${prNumber === null ? "" : `   (pull request #${prNumber})`}\n` +
      `  commit ${commit}   built ${builtAt}\n  database ${REVIEW_DB}   api :${PORT_API}\n\n` +
      `  The login footer shows that branch and commit. If it shows anything else you are\n` +
      `  looking at a cached page -- hard-reload before giving feedback.\n\n` +
      `  Ctrl+C to stop.\n${rule}\n`,
  );
}

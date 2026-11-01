// `npm run verify` clears this marker first and writes it last, holding the one commit it passed on; the pre-push hook refuses
// any other (scripts/check-verified.mjs). Written only on a clean tree: a pass over uncommitted changes vouches for no commit.
import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const marker = git("rev-parse", "--git-path", "clinic-os-verified");

if (process.argv[2] === "--clear") {
  rmSync(marker, { force: true });
} else if (git("status", "--porcelain") !== "") {
  console.log("verify passed on a tree with uncommitted changes, so no push marker was written. Commit, then verify.");
} else {
  const head = git("rev-parse", "HEAD");
  writeFileSync(marker, `${head}\n`);
  console.log(`verify passed on ${head}; a push of exactly this commit is allowed.`);
}

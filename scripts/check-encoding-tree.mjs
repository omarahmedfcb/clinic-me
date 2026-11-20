// Verify-time: the pre-push encoding check run over every tracked text file, not only the pushed diff (ruled 2026-11-20).
// A mangled Arabic literal already on a branch, or merged in, is refused here before any push is attempted.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { findEncodingDamage } from "./check-encoding.mjs";

const TEXT = /\.(ts|tsx|mts|mjs|cjs|js|json|sql|md|csv|html|css|prisma|ya?ml)$/;

/** The whole of each file as a diff of added lines, so the hook's own rules, exemptions and allow-comments apply unchanged. */
export function treeAsDiff(files) {
  return files.map(({ path, content }) => [`+++ b/${path}`, ...content.split(/\r?\n/).map((line) => `+${line}`)].join("\n")).join("\n");
}

if (process.argv[1]?.endsWith("check-encoding-tree.mjs")) {
  const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter((path) => TEXT.test(path));
  const findings = findEncodingDamage(treeAsDiff(tracked.map((path) => ({ path, content: readFileSync(path, "utf8") }))));
  for (const finding of findings) console.error(`  ${finding.file}: ${finding.reason}\n    ${finding.line}`);
  console.log(findings.length === 0 ? `encoding: ${tracked.length} tracked files clean` : `encoding: ${findings.length} damaged line(s)`);
  process.exit(findings.length === 0 ? 0 : 1);
}

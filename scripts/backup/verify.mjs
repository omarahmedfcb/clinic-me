// The restore drill's judgements, with no I/O: which backup pair to restore, and whether what came
// back matches the source. A drill that only counts rows passes a backup that lost every file.

import { kindOf, parseStamp } from "./plan.mjs";

/**
 * The newest stamp for which BOTH artefacts exist.
 *
 * A dump whose attachment archive failed to upload is not a restorable backup, and picking the
 * newest of each independently would silently pair a dump with the previous night's files.
 */
export function newestCompletePair(keys) {
  const byStamp = new Map();
  for (const key of keys) {
    const kind = kindOf(key);
    const at = kind === null ? null : parseStamp(key);
    if (kind === null || at === null) continue;
    const stamp = key.replace(/^.*?(\d{8}T\d{6}Z).*$/, "$1");
    if (!byStamp.has(stamp)) byStamp.set(stamp, { stamp, at });
    byStamp.get(stamp)[kind] = key;
  }

  const complete = [...byStamp.values()].filter((entry) => entry.dump && entry.attachments);
  if (complete.length === 0) return null;
  complete.sort((left, right) => right.at.getTime() - left.at.getTime());
  return complete[0];
}

/** Tables present in one side and not the other, and tables whose counts differ. */
export function compareRowCounts(source, restored) {
  const problems = [];
  for (const [table, count] of Object.entries(source)) {
    if (!(table in restored)) problems.push(`${table}: missing from the restore (source has ${count})`);
    else if (restored[table] !== count) problems.push(`${table}: source ${count}, restored ${restored[table]}`);
  }
  for (const table of Object.keys(restored)) {
    if (!(table in source)) problems.push(`${table}: present in the restore and not in the source`);
  }
  return problems;
}

/**
 * Whether the restored files match both the source directory and the rows that point at them.
 *
 * The row count is the half DEPLOY.md §7 records as the old drill's blind spot: every `attachments`
 * row restores from the dump whether or not a single file came back with it.
 */
export function compareAttachments({ sourceFiles, restoredFiles, rowsInRestore }) {
  const problems = [];
  if (restoredFiles !== sourceFiles) {
    problems.push(`attachment files: source ${sourceFiles}, restored ${restoredFiles}`);
  }
  if (restoredFiles !== rowsInRestore) {
    problems.push(
      `attachment files (${restoredFiles}) do not match attachments rows (${rowsInRestore}) — ` +
        "a restore that brings back records whose downloads fail",
    );
  }
  return problems;
}

/** Digests that disagree, named by the path whose bytes changed. */
export function compareDigests(source, restored) {
  const problems = [];
  for (const [path, digest] of Object.entries(source)) {
    if (!(path in restored)) problems.push(`${path}: not in the restored archive`);
    else if (restored[path] !== digest) problems.push(`${path}: restored bytes differ from the source`);
  }
  return problems;
}

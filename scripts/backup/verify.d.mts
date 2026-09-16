// Types for verify.mjs, the restore drill's judgements. Plain JavaScript for the same reason
// plan.mjs is: the drill runs with bare node on a server that has no build step.

export interface BackupPair {
  stamp: string;
  at: Date;
  dump: string;
  attachments: string;
}

/** The newest stamp for which both artefacts exist, or null when no pair is complete. */
export function newestCompletePair(keys: string[]): BackupPair | null;

/** Human-readable problems, one per disagreeing table. Empty means the counts match exactly. */
export function compareRowCounts(source: Record<string, number>, restored: Record<string, number>): string[];

export function compareAttachments(input: {
  sourceFiles: number;
  restoredFiles: number;
  rowsInRestore: number;
}): string[];

export function compareDigests(source: Record<string, string>, restored: Record<string, string>): string[];

// Types for decide.mjs, which stays plain JavaScript because the server runs it with bare node, before the API is built.
export const HOUR_MS: number;
export const TOLERANCE_MS: number;
export type Measured =
  | { ok: true; offsetMs: number; hours: number; medianMs: number; samples: number; shifted: number; small: number }
  | { ok: false; reason: "FRESH_OR_ALREADY_CORRECTED" | "UNEXPECTED_OFFSET"; medianMs?: number; samples: number; small: number };
export interface Write { atMs: number; previous: Record<string, unknown> | null; next: Record<string, unknown> }
export function measureOffset(deltasMs: number[]): Measured;
export function inChainOrder<W extends Write>(writes: W[]): W[];
export function changedColumns(write: Write, columns: string[]): { column: string; value: number | null }[];
export function pathOf(changed: { value: number | null }[], atMs: number, offsetMs: number): "prisma" | "sql" | "CONFLICTING" | "UNDETERMINED";
export function decideAuditedRow(current: Record<string, unknown>, writes: Write[], columns: string[], offsetMs: number): { shift: string[]; unexplained: { column: string; why: string }[] };
export function decideUnauditedTable(classes: Record<string, string>, nonNullCounts: Record<string, number>): { shift: string[]; perRow: string[]; refused: { column: string; kind: string; values: number }[] };
export function applyRowRulings(values: { id: string; column: string }[], rulings: Map<string, "keep" | "shift">): { shift: { id: string; column: string }[]; keep: { id: string; column: string }[]; missing: { id: string; column: string }[] };

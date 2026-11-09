// 2c, pure: from a row's current values and its audit trail, which of its timestamps Prisma wrote under a non-UTC session
// (shift), which SQL stamped (keep), and which nothing explains (stop). No I/O; the runner reads and writes.
export const HOUR_MS = 3_600_000;
export const TOLERANCE_MS = 10 * 60_000;
const near = (a, b) => Math.abs(a - b) <= TOLERANCE_MS;
const instant = (value) => (value === null || value === undefined ? null : Date.parse(value));

export function measureOffset(deltasMs) {
  const large = deltasMs.filter((delta) => Math.abs(delta) > HOUR_MS).sort((a, b) => a - b);
  const small = deltasMs.length - large.length;
  if (large.length === 0) return { ok: false, reason: "FRESH_OR_ALREADY_CORRECTED", samples: deltasMs.length, small };
  const median = large[Math.floor(large.length / 2)];
  const hours = Math.round(median / HOUR_MS);
  if (hours < 1 || hours > 14 || !near(median, hours * HOUR_MS)) {
    return { ok: false, reason: "UNEXPECTED_OFFSET", medianMs: median, samples: deltasMs.length, small };
  }
  return { ok: true, offsetMs: hours * HOUR_MS, hours, medianMs: median, samples: deltasMs.length, shifted: large.length, small };
}

export function changedColumns(write, columns) {
  return columns
    .map((column) => ({ column, before: instant(write.previous?.[column]), after: instant(write.next?.[column]) }))
    .filter(({ before, after }) => (write.previous === null ? after !== null : before !== after))
    .map(({ column, after }) => ({ column, value: after }));
}

export function pathOf(changed, atMs, offsetMs) {
  let prisma = false;
  let sql = false;
  for (const { value } of changed) {
    if (value === null) continue;
    if (near(atMs - value, offsetMs)) prisma = true;
    else if (near(atMs - value, 0)) sql = true;
  }
  if (prisma && sql) return "CONFLICTING";
  return prisma ? "prisma" : sql ? "sql" : "UNDETERMINED";
}

export function decideAuditedRow(current, writes, columns, offsetMs) {
  const last = new Map();
  for (const write of writes) {
    const changed = changedColumns(write, columns);
    const path = pathOf(changed, write.atMs, offsetMs);
    for (const { column, value } of changed) last.set(column, { path, value });
  }
  const shift = [];
  const unexplained = [];
  for (const column of columns) {
    const now = instant(current[column]);
    if (now === null) continue;
    const written = last.get(column);
    if (written === undefined) unexplained.push({ column, why: "NO_AUDIT_STAMP" });
    else if (written.value !== now) unexplained.push({ column, why: "CHANGED_OUTSIDE_THE_AUDIT_TRAIL" });
    else if (written.path === "prisma") shift.push(column);
    else if (written.path !== "sql") unexplained.push({ column, why: written.path });
  }
  return { shift, unexplained };
}

export function decideUnauditedTable(classes, nonNullCounts) {
  const shift = [];
  const perRow = [];
  const refused = [];
  for (const [column, count] of Object.entries(nonNullCounts)) {
    const kind = classes[column];
    if (count === 0 || kind === "database") continue;
    if (kind === "app") shift.push(column);
    else if (kind === "mixed") perRow.push(column);
    else refused.push({ column, kind: kind ?? "UNLISTED", values: count });
  }
  return { shift, perRow, refused };
}

export function applyRowRulings(values, rulings) {
  const decided = { shift: [], keep: [], missing: [] };
  for (const { id, column } of values) {
    const ruling = rulings.get(`${id}|${column}`);
    if (ruling === undefined) decided.missing.push({ id, column });
    else decided[ruling === "shift" ? "shift" : "keep"].push({ id, column });
  }
  return decided;
}

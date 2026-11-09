// 2c, pure: the evidence rules ruled 2026-11-09, turned into row rulings for the deploy day's own data. A row the rules do not
// cover comes out unruled, so measure stops on it. No I/O; propose-rulings.mjs gathers the evidence.
export const SYSTEM_ACTOR_ID = "019b76da-a800-7000-8000-000000000001";
export const MACHINE_IDENTITIES = { [SYSTEM_ACTOR_ID]: "20260822170100_system_actor", "019b76da-a800-7000-8000-000000000002": "20261101062000_platform_reader" };
const TOLERANCE_MS = 10 * 60_000;
const near = (a, b) => Math.abs(a - b) <= TOLERANCE_MS;
const hours = (ms) => (ms / 3_600_000).toFixed(3);

export const TABLE_CLASSES = {
  users: { created_at: "mixed", updated_at: "mixed", last_login_at: "app", totp_confirmed_at: "app" },
  bot_credentials: { created_at: "app", issued_at: "app", last_used_at: "app", revoked_at: "app", updated_at: "app" },
  outbound_message_intents: { appointment_start: "app", created_at: "mixed", expires_at: "app", failed_at: "app", next_attempt_at: "app", respond_by: "app", responded_at: "app", sent_at: "app", updated_at: "app" },
};

export function proposeRows({ offsetMs, users, intents, conversations }) {
  const rows = [];
  const unruled = [];
  for (const u of users) {
    let decision = null;
    let evidence = "";
    if (MACHINE_IDENTITIES[u.id] !== undefined) {
      decision = "keep";
      evidence = u.id === SYSTEM_ACTOR_ID
        ? "The system actor, inserted by migration 20260822170100_system_actor (SQL): kept."
        : `A machine identity, inserted by migration ${MACHINE_IDENTITIES[u.id]} (SQL, now()): kept.`;
    } else if (u.membershipAuditMinusCreatedMs !== null && near(u.membershipAuditMinusCreatedMs, offsetMs)) {
      decision = "shift";
      evidence = `Created by Prisma: its membership's audited CREATE is ${hours(u.membershipAuditMinusCreatedMs)} h after the stored created_at.`;
    } else if (u.membershipAuditMinusCreatedMs === null && u.isOperator) {
      decision = "shift";
      evidence = "An operator account (no membership), created by Prisma's platform-admin path: shifted.";
    }
    if (decision === null) unruled.push({ table: "users", id: u.id, why: "NEITHER_THE_SYSTEM_ACTOR_NOR_A_PRISMA_CREATED_USER" });
    else for (const column of ["created_at", "updated_at"]) rows.push({ table: "users", id: u.id, column, decision, evidence });
  }
  for (const i of intents) {
    const trigger = i.kind === "CALL_IN" || i.kind === "VISIT_DOCUMENTS";
    if (trigger && i.eventAuditMinusCreatedMs !== null && near(i.eventAuditMinusCreatedMs, 0)) {
      rows.push({ table: "outbound_message_intents", id: i.id, column: "created_at", decision: "keep",
        evidence: `${i.kind}, inserted by the SQL trigger enqueue_message_intent() (created_at DEFAULT now()): ${hours(i.eventAuditMinusCreatedMs)} h from the enqueuing event's audited time. Kept.` });
    } else if (i.kind === "APPOINTMENT_REMINDER") {
      rows.push({ table: "outbound_message_intents", id: i.id, column: "created_at", decision: "shift", evidence: "APPOINTMENT_REMINDER, created by Prisma createMany (outbound-messages.ts): shifted." });
    } else {
      unruled.push({ table: "outbound_message_intents", id: i.id, why: trigger ? "TRIGGER_KIND_NOT_AT_ITS_EVENT_TIME" : `UNKNOWN_KIND_${i.kind}` });
    }
  }
  for (const c of conversations) {
    if (c.lastMessageCorrectedMs === null) {
      unruled.push({ table: "conversations", id: c.id, why: "NO_MESSAGE_TO_COMPARE" });
      continue;
    }
    const keepOk = c.updatedMs >= c.lastMessageCorrectedMs;
    const shiftOk = c.updatedMs + offsetMs >= c.lastMessageCorrectedMs;
    if (keepOk === shiftOk) {
      unruled.push({ table: "conversations", id: c.id, why: keepOk ? "BOTH_CHOICES_FOLLOW_THE_LAST_MESSAGE" : "NEITHER_CHOICE_FOLLOWS_THE_LAST_MESSAGE" });
      continue;
    }
    rows.push({ table: "conversations", id: c.id, column: "updated_at", decision: keepOk ? "keep" : "shift",
      evidence: `updated_at against its last message's corrected created_at: only ${keepOk ? "keeping" : "shifting"} it leaves updated_at at or after the last message (ruled 2026-11-09).` });
  }
  return { rows, unruled };
}

export function disagreements(proposed, committed) {
  const ruled = new Map(committed.map((r) => [`${r.table}|${r.id}|${r.column}`, r.decision]));
  return proposed.filter((r) => ruled.has(`${r.table}|${r.id}|${r.column}`) && ruled.get(`${r.table}|${r.id}|${r.column}`) !== r.decision)
    .map((r) => ({ table: r.table, id: r.id, column: r.column, why: `DISAGREES_WITH_THE_COMMITTED_RULING_${ruled.get(`${r.table}|${r.id}|${r.column}`)}` }));
}

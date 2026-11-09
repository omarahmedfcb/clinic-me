// Types for propose.mjs, which stays plain JavaScript because the server runs it with bare node, before the API is built.
export const SYSTEM_ACTOR_ID: string;
export const MACHINE_IDENTITIES: Record<string, string>;
export const TABLE_CLASSES: Record<string, Record<string, string>>;
export interface Evidence {
  offsetMs: number;
  users: { id: string; membershipAuditMinusCreatedMs: number | null; isOperator: boolean }[];
  intents: { id: string; kind: string; eventAuditMinusCreatedMs: number | null }[];
  conversations: { id: string; updatedMs: number; lastMessageCorrectedMs: number | null }[];
}
export interface RowRuling { table: string; id: string; column: string; decision: "keep" | "shift"; evidence: string }
export function disagreements(proposed: RowRuling[], committed: Omit<RowRuling, "evidence">[]): { table: string; id: string; column: string; why: string }[];
export function proposeRows(evidence: Evidence): { rows: RowRuling[]; unruled: { table: string; id: string; why: string }[] };

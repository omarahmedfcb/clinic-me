-- Ruled on #327 (2026-11-28): no path leaves a patient ARRIVED, so a row still ARRIVED with no visit is moved on to WAITING, once,
-- from its arrival, under the system actor so the audit trigger records it. No appointment_events row, so no webhook or message fires.
SELECT set_config('app.current_actor_id', system_actor_id()::text, false);
UPDATE appointments a
   SET status = 'WAITING',
       waiting_started_at = COALESCE(a.waiting_started_at, a.arrived_at, a.updated_at),
       updated_by = system_actor_id(),
       updated_at = CURRENT_TIMESTAMP
 WHERE a.status = 'ARRIVED'
   AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.appointment_id = a.id);
SELECT set_config('app.current_actor_id', '', false);

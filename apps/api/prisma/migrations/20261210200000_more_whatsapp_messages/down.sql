-- Rows of the four new kinds cannot satisfy the older list, so they go first; they are notices already sent or waiting, not clinical records.
DELETE FROM outbound_message_intents WHERE kind IN ('BOOKING_RESCHEDULED', 'BOOKING_CANCELLED', 'NO_SHOW_FOLLOWUP', 'QUEUE_TURN_NEAR');
ALTER TABLE outbound_message_intents DROP CONSTRAINT outbound_message_intents_kind_known;
ALTER TABLE outbound_message_intents ADD CONSTRAINT outbound_message_intents_kind_known
    CHECK (kind IN ('APPOINTMENT_REMINDER', 'REMINDER_AUTO_CANCELLED', 'CALL_IN', 'VISIT_DOCUMENTS', 'VACCINE_DUE', 'BOOKING_CONFIRMED', 'DOCTOR_DAY_OFF', 'PATIENT_SHEET'));

-- Four more messages the platform sends on its own: the desk moved or cancelled a booking (BOOKING_RESCHEDULED, BOOKING_CANCELLED), a
-- patient was marked absent (NO_SHOW_FOLLOWUP), and a waiting patient is nearly next (QUEUE_TURN_NEAR). All four name an appointment, so the
-- "names its subject" check from the vaccination migration already covers them. Only the list of known kinds grows.
ALTER TABLE outbound_message_intents DROP CONSTRAINT outbound_message_intents_kind_known;
ALTER TABLE outbound_message_intents ADD CONSTRAINT outbound_message_intents_kind_known
    CHECK (kind IN ('APPOINTMENT_REMINDER', 'REMINDER_AUTO_CANCELLED', 'CALL_IN', 'VISIT_DOCUMENTS', 'VACCINE_DUE', 'BOOKING_CONFIRMED', 'DOCTOR_DAY_OFF', 'PATIENT_SHEET',
                  'BOOKING_RESCHEDULED', 'BOOKING_CANCELLED', 'NO_SHOW_FOLLOWUP', 'QUEUE_TURN_NEAR'));

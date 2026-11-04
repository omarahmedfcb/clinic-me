-- Reverses 20261103140700_section_templates. A doctor's copy is a setting they can make again; no visit has read one yet.
DROP TABLE "doctor_section_templates";
DROP FUNCTION enforce_section_template_defaults();
DROP TABLE "specialty_templates";

DELETE FROM _prisma_migrations WHERE migration_name = '20261103140700_section_templates';

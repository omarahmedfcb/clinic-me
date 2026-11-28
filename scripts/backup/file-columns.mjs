// Every column naming a stored file, which the restore drill checks against the restored archives, and the file-looking text
// columns that are not files; a column on neither list fails file-columns.integration.spec and is refused by the drill.

export const FILE_COLUMNS = Object.freeze([
  "attachments.storage_key",
  "attendance_sessions.in_selfie_key",
  "attendance_sessions.out_selfie_key",
  "doctors.signature_storage_key",
  "doctors.stamp_storage_key",
  "office_files.storage_key",
  "operator_message_clinic_files.storage_key",
  "operator_message_files.storage_key",
  "platform_clinic_contracts.storage_key",
  "staff_members.face_photo_key",
  "team_thread_attachments.storage_key",
  "tenants.logo_storage_key",
  "users.photo_storage_key",
]);

export const NOT_FILE_COLUMNS = Object.freeze([
  "archive_entries.file_name",
  "archive_entries.path",
  "attachments.file_name",
  "office_files.file_name",
  "operator_message_clinic_files.file_name",
  "operator_message_files.file_name",
  "outbound_message_intents.dedupe_key",
  "patient_imports.file_name",
  "patient_imports.file_sha256",
  "platform_clinic_contracts.file_name",
  "support_session_requests.path",
  "team_thread_attachments.file_name",
  "vaccination_entries.dose_key",
]);

export const LOOKS_LIKE_A_FILE_SQL =
  "select table_name || '.' || column_name as col from information_schema.columns " +
  "where table_schema = 'public' and data_type = 'text' " +
  "and (column_name ~ '_key$' or column_name ~ '(photo|selfie|image|signature|stamp|logo|file|path|attachment|storage)') order by 1";

export function unlistedColumns(candidates) {
  return candidates.filter((col) => !FILE_COLUMNS.includes(col) && !NOT_FILE_COLUMNS.includes(col));
}

export function fileColumnsOrRefusal(candidates) {
  const unlisted = unlistedColumns(candidates);
  if (unlisted.length > 0) {
    return { refused: `columns that look like stored files are on neither list in scripts/backup/file-columns.mjs: ${unlisted.join(", ")}` };
  }
  return { columns: FILE_COLUMNS.filter((col) => candidates.includes(col)) };
}

// What a deployed API must be given. One list, read by the boot-time check and by the compose guard,
// so a variable cannot be required by the code and absent from the file that starts the container.

export interface RequiredVariable {
  name: string;
  /** Where it is read, so a reader can check this list against the code rather than trusting it. */
  readBy: string;
  /**
   * `boot` refuses to start without it. `deferred` is read the first time something needs it, which
   * is the dangerous kind: the container starts, the clinic uses it, and the failure arrives mid-day.
   * Compose gives both `:?` so the difference stops mattering on a server.
   */
  when: "boot" | "deferred";
}

export const REQUIRED_SERVER_ENV: readonly RequiredVariable[] = [
  { name: "APP_DATABASE_URL", readBy: "src/prisma/client.ts", when: "boot" },
  { name: "JWT_SECRET", readBy: "src/modules/auth/jwt.ts", when: "boot" },
  {
    name: "SLOT_TOKEN_SECRET",
    readBy: "src/modules/appointments/slot-token.ts",
    when: "deferred",
  },
  {
    name: "ATTACHMENTS_STORAGE_BACKEND",
    readBy: "src/modules/attachments/storage/storage.config.ts",
    when: "boot",
  },
  {
    name: "ATTACHMENTS_STORAGE_ROOT",
    readBy: "src/modules/attachments/storage/storage.config.ts",
    when: "boot",
  },
] as const;

/**
 * Every variable the API's code reads, and so every line `.env.example` must carry: `env-example.spec.ts` scans the code and
 * fails when the code, this list and that file disagree. `required` on a server; `optional` with a stated default or absence;
 * `development` only on a laptop or in tests, never on a server.
 */
export type VariableUse = "required" | "optional" | "development";
const v = (name: string, use: VariableUse) => ({ name, use }) as const;
export const SERVER_ENV: readonly { name: string; use: VariableUse }[] = [
  v("APP_DATABASE_URL", "required"),
  v("DATABASE_URL", "required"),
  v("JWT_SECRET", "required"),
  v("SLOT_TOKEN_SECRET", "required"),
  v("ATTACHMENTS_STORAGE_BACKEND", "required"),
  v("ATTACHMENTS_STORAGE_ROOT", "required"),
  v("TEAM_MESSAGES_STORAGE_ROOT", "required"),
  v("NODE_ENV", "required"),
  v("DEPLOYED_COMMIT", "required"),
  v("ATTACHMENTS_S3_ENDPOINT", "optional"),
  v("ATTACHMENTS_S3_BUCKET", "optional"),
  v("ATTACHMENTS_S3_REGION", "optional"),
  v("ATTACHMENTS_S3_ACCESS_KEY_ID", "optional"),
  v("ATTACHMENTS_S3_SECRET_ACCESS_KEY", "optional"),
  v("ATTACHMENTS_S3_PREFIX", "optional"),
  v("PORT", "optional"),
  v("TRUST_PROXY", "optional"),
  v("CORS_ORIGINS", "optional"),
  v("PUBLIC_APP_URL", "optional"),
  v("DEFAULT_PHONE_COUNTRY", "optional"),
  v("OPERATOR_TOTP", "optional"),
  v("OUTBOUND_INTERVAL_MS", "optional"),
  v("WEBHOOK_DISPATCH_INTERVAL_MS", "optional"),
  v("SUBSCRIPTION_EXEMPT_PHONE_NUMBER_IDS", "optional"),
  v("WHATSAPP_ACCESS_TOKEN", "optional"),
  v("WHATSAPP_APP_ID", "optional"),
  v("WHATSAPP_APP_SECRET", "optional"),
  v("WHATSAPP_VERIFY_TOKEN", "optional"),
  v("WHATSAPP_ENCRYPTION_KEY", "optional"),
  v("WHATSAPP_ES_CONFIG_ID", "optional"),
  v("WHATSAPP_GRAPH_VERSION", "optional"),
  v("WHATSAPP_ENV_NUMBER_MODE", "optional"),
  v("WHATSAPP_WABA_ID", "optional"),
  v("WHATSAPP_VACCINE_DUE_TEMPLATE", "optional"),
  v("WHATSAPP_BOOKING_CONFIRMED_TEMPLATE", "optional"),
  v("WHATSAPP_DOCTOR_DAY_OFF_TEMPLATE", "optional"),
  v("WHATSAPP_PATIENT_SHEET_TEMPLATE", "optional"),
  v("WHATSAPP_STAFF_LINK_TEMPLATE", "optional"),
  v("WHATSAPP_BOOKING_RESCHEDULED_TEMPLATE", "optional"),
  v("WHATSAPP_BOOKING_CANCELLED_TEMPLATE", "optional"),
  v("WHATSAPP_NO_SHOW_FOLLOWUP_TEMPLATE", "optional"),
  v("WHATSAPP_QUEUE_TURN_NEAR_TEMPLATE", "optional"),
  v("WHATSAPP_OPT_OUT_TEMPLATES", "optional"),
  v("BOT_CREDENTIAL_ID", "optional"),
  v("BOT_CREDENTIAL_SECRET", "optional"),
  v("API_BASE_URL", "optional"),
  v("OPENAI_API_KEY", "optional"),
  v("OPENAI_MODEL", "optional"),
  v("OPENAI_REASONING_EFFORT", "optional"),
  v("BOT_SANDBOX", "development"),
  v("SANDBOX_WEBHOOK_URL", "development"),
  v("SANDBOX_WEBHOOK_PORT", "development"),
  v("SANDBOX_WEBHOOK_SECRET", "development"),
  v("SEED_REFERENCE_DATE", "development"),
  v("SEED_REVIEW_WHATSAPP", "development"),
  v("SHADOW_DATABASE_URL", "development"),
  v("TEST_DATABASE_URL", "development"),
  v("TEST_APP_DATABASE_URL", "development"),
  v("TEST_OBSERVER_URL", "development"),
  v("TEST_CANNOT_CREATE_DATABASES", "development"),
  v("TEST_DB_RESET", "development"),
  v("FIXTURE_PHONE_SEQUENCE", "development"),
];

/** The S3 settings, required only when the backend is `s3` — the config module refuses without them. */
export const S3_SERVER_ENV: readonly string[] = [
  "ATTACHMENTS_S3_ENDPOINT",
  "ATTACHMENTS_S3_BUCKET",
  "ATTACHMENTS_S3_REGION",
  "ATTACHMENTS_S3_ACCESS_KEY_ID",
  "ATTACHMENTS_S3_SECRET_ACCESS_KEY",
] as const;

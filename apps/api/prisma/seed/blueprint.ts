import type { MembershipRole, ServiceType } from "../../src/generated/prisma/client.ts";

/**
 * The static shape of the seeded world: two clinics, their staff, their services and their
 * working weeks. Everything here is written by hand; the volume data (patients, appointments,
 * visits, payments) is generated from it in seed-clinic.ts.
 *
 * Two tenants is the point, not a round number. Tenant isolation is the rule the whole system is
 * built around, and with a single clinic in the database a broken `tenantId` filter looks
 * identical to a working one -- every query returns the right rows because there are no wrong
 * rows to return. The founder's Definition of Done requires checking cross-tenant access by hand,
 * and that is only possible with a second clinic holding data he can try to reach and must not.
 */

/**
 * The password every seeded human account shares.
 *
 * The value names itself so that neither a human reviewer nor a secret scanner has to work out
 * whether this is a real credential that leaked into Git -- the same convention as
 * `ci-only-password-not-a-secret` in .github/workflows/ci.yml. It only ever unlocks fake patients
 * in a local development database, and it is printed to the console on every seed run.
 */
export const SEED_PASSWORD = "dev-only-not-a-real-password";

/** Egypt's working week runs Sunday to Thursday. 0 = Sunday, matching JavaScript's getUTCDay(). */
export const WORKING_WEEKDAYS = [0, 1, 2, 3, 4] as const;

export interface StaffBlueprint {
  /** Stable key used to wire doctors and appointment actors together while seeding. */
  key: string;
  fullName: string;
  phoneE164: string;
  email: string | null;
  role: MembershipRole;
  /** Present only for DOCTOR memberships. */
  doctor?: {
    specialty: string;
    licenseNumber: string;
    title: string;
    /** Local wall-clock working hours, applied on every working weekday. */
    shift: { startHour: number; startMinute: number; endHour: number; endMinute: number };
    break: { startHour: number; startMinute: number; endHour: number; endMinute: number; label: string };
  };
}

export interface ServiceBlueprint {
  nameAr: string;
  nameEn: string;
  type: ServiceType;
  durationMinutes: number;
  /** Integer minor units -- piastres. Never a float, never formatted (CLAUDE.md). */
  priceMinor: number;
}

export interface ClinicBlueprint {
  slug: string;
  name: string;
  phone: string;
  address: string;
  timezone: string;
  locale: string;
  currency: string;
  /** Deterministic PRNG seed, so each clinic generates its own stable data. */
  randomSeed: number;
  patientCount: number;
  staff: StaffBlueprint[];
  services: ServiceBlueprint[];
}

/**
 * A doctor who works at both clinics. This is not filler: PHASE-1.md's Definition of Done
 * requires proving the tenant switcher works for a user with two memberships, and that is
 * untestable unless such a user exists in the seed. She appears in both blueprints below with the
 * same phone number, which is what makes her one `users` row with two `memberships`.
 */
const SHARED_DOCTOR_PHONE = "+201001234567";

const NILE_FAMILY: ClinicBlueprint = {
  slug: "nile-family-clinic",
  name: "عيادة النيل لطب الأسرة",
  phone: "+20223456789",
  address: "١٢ شارع النصر، المعادي، القاهرة",
  timezone: "Africa/Cairo",
  locale: "ar-EG",
  currency: "EGP",
  randomSeed: 20260823,
  patientCount: 120,
  staff: [
    {
      key: "owner",
      fullName: "أحمد عبد الرحمن الشناوي",
      phoneE164: "+201005551001",
      email: "owner@nile-family.example",
      role: "OWNER",
    },
    {
      key: "admin",
      fullName: "منى سيد فهمي",
      phoneE164: "+201005551002",
      email: "admin@nile-family.example",
      role: "ADMIN",
    },
    {
      key: "reception",
      fullName: "شيماء طارق بدوي",
      phoneE164: "+201005551003",
      email: "reception@nile-family.example",
      role: "RECEPTIONIST",
    },
    {
      key: "doctor-hisham",
      fullName: "هشام محمود الديب",
      phoneE164: "+201005551004",
      email: "h.eldeeb@nile-family.example",
      role: "DOCTOR",
      doctor: {
        specialty: "طب الأسرة",
        licenseNumber: "EG-FM-10482",
        title: "استشاري",
        shift: { startHour: 9, startMinute: 0, endHour: 14, endMinute: 0 },
        break: { startHour: 11, startMinute: 30, endHour: 12, endMinute: 0, label: "استراحة" },
      },
    },
    {
      key: "doctor-shared",
      fullName: "دينا كريم القاضي",
      phoneE164: SHARED_DOCTOR_PHONE,
      email: "d.elkady@example.com",
      role: "DOCTOR",
      doctor: {
        specialty: "طب الأطفال",
        licenseNumber: "EG-PD-20117",
        title: "أخصائي",
        shift: { startHour: 16, startMinute: 0, endHour: 20, endMinute: 0 },
        break: { startHour: 18, startMinute: 0, endHour: 18, endMinute: 30, label: "استراحة" },
      },
    },
  ],
  services: [
    { nameAr: "كشف جديد", nameEn: "New consultation", type: "NEW", durationMinutes: 30, priceMinor: 30000 },
    { nameAr: "إعادة كشف", nameEn: "Follow-up", type: "FOLLOW_UP", durationMinutes: 20, priceMinor: 15000 },
    { nameAr: "متابعة ضغط وسكر", nameEn: "Chronic care follow-up", type: "FOLLOW_UP", durationMinutes: 20, priceMinor: 18000 },
    { nameAr: "تطعيم", nameEn: "Vaccination", type: "PROCEDURE", durationMinutes: 15, priceMinor: 12000 },
  ],
};

const SHIFA_DERM: ClinicBlueprint = {
  slug: "shifa-derm-center",
  name: "مركز الشفاء للجلدية والتجميل",
  phone: "+20342345678",
  address: "٤٥ شارع فوزي معاذ، سموحة، الإسكندرية",
  timezone: "Africa/Cairo",
  locale: "ar-EG",
  currency: "EGP",
  randomSeed: 77120264,
  patientCount: 80,
  staff: [
    {
      key: "owner",
      fullName: "مصطفى عصام الغباشي",
      phoneE164: "+201115552001",
      email: "owner@shifa-derm.example",
      role: "OWNER",
    },
    {
      key: "reception",
      fullName: "ياسمين وليد الشربيني",
      phoneE164: "+201115552002",
      email: "reception@shifa-derm.example",
      role: "RECEPTIONIST",
    },
    {
      key: "doctor-shared",
      fullName: "دينا كريم القاضي",
      phoneE164: SHARED_DOCTOR_PHONE,
      email: "d.elkady@example.com",
      role: "DOCTOR",
      doctor: {
        specialty: "الأمراض الجلدية",
        licenseNumber: "EG-DM-30455",
        title: "أخصائي",
        shift: { startHour: 10, startMinute: 0, endHour: 15, endMinute: 0 },
        break: { startHour: 12, startMinute: 30, endHour: 13, endMinute: 0, label: "استراحة" },
      },
    },
  ],
  services: [
    { nameAr: "كشف جلدية", nameEn: "Dermatology consultation", type: "NEW", durationMinutes: 30, priceMinor: 40000 },
    { nameAr: "متابعة علاج", nameEn: "Treatment follow-up", type: "FOLLOW_UP", durationMinutes: 20, priceMinor: 20000 },
    { nameAr: "جلسة ليزر", nameEn: "Laser session", type: "PROCEDURE", durationMinutes: 45, priceMinor: 90000 },
  ],
};

export const CLINICS: readonly ClinicBlueprint[] = [NILE_FAMILY, SHIFA_DERM];

/** The user who holds a membership in both clinics, identified the way the seed links them. */
export const SHARED_STAFF_PHONE = SHARED_DOCTOR_PHONE;

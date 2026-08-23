/**
 * Egyptian Arabic name pools for seeded patients.
 *
 * Why real names matter here: the entire UI is Arabic and RTL-first, and Latin placeholder names
 * ("Test Patient 47") silently hide the problems this data exists to expose -- line-height and
 * baseline issues with Arabic glyphs, text that overflows a fixed-width cell once it is twice as
 * long, sorting that looks arbitrary, and mixed-direction rendering when a name sits next to a
 * Latin-digit phone number. A seeded database full of Latin names would let a broken RTL layout
 * pass review.
 *
 * Composition follows the ordinary Egyptian convention: given name, father's given name, then
 * family name -- "محمد أحمد الشناوي". Two-part names are common in practice too, so a minority of
 * seeded patients get one.
 */

export const MALE_GIVEN_NAMES = [
  "محمد", "أحمد", "محمود", "مصطفى", "خالد", "عمرو", "هشام", "طارق",
  "شريف", "ياسر", "وليد", "سامح", "هاني", "إيهاب", "تامر", "كريم",
  "عصام", "رامي", "أيمن", "حسام", "مينا", "بيشوي", "جرجس", "عماد",
  "صلاح", "فتحي", "رفعت", "نبيل", "سيد", "جمال",
] as const;

export const FEMALE_GIVEN_NAMES = [
  "فاطمة", "عائشة", "مريم", "نورا", "هبة", "دينا", "رانيا", "منى",
  "سلمى", "ياسمين", "هدى", "أميرة", "شيماء", "نهى", "إيمان", "سارة",
  "مي", "ولاء", "غادة", "إنجي", "مادلين", "مارينا", "نيفين", "سماح",
  "عبير", "أسماء", "زينب", "خديجة", "رحمة", "آية",
] as const;

export const FAMILY_NAMES = [
  "عبد الرحمن", "السيد", "حسن", "إبراهيم", "عبد العزيز", "الشناوي",
  "فهمي", "زكي", "رشدي", "الديب", "عبد الله", "سليمان", "مرسي",
  "الغباشي", "شعبان", "القاضي", "بدوي", "الحديدي", "عوض", "صبري",
  "الشربيني", "المصري", "عبد الحميد", "خليل", "منصور", "الجندي",
  "طنطاوي", "الأنصاري", "حمدي", "شاهين",
] as const;

/**
 * Free-text clinical and booking phrases, so that Arabic text appears in every field a clinic
 * actually reads on screen -- not only in names. Deliberately short and mundane; these are the
 * kind of notes reception and doctors really type.
 */
export const COMPLAINTS = [
  "صداع مستمر منذ أسبوع",
  "ألم في المعدة بعد الأكل",
  "كحة وارتفاع في الحرارة",
  "ألم أسفل الظهر",
  "دوخة وإرهاق عام",
  "التهاب في الحلق",
  "متابعة ضغط الدم",
  "طفح جلدي في الذراع",
  "ألم في الركبة عند المشي",
  "متابعة نتائج التحاليل",
] as const;

export const DIAGNOSES = [
  "التهاب الجيوب الأنفية",
  "نزلة معوية حادة",
  "التهاب الشعب الهوائية",
  "شد عضلي أسفل الظهر",
  "أنيميا نقص الحديد",
  "التهاب لوزتين",
  "ارتفاع ضغط الدم — تحت السيطرة",
  "حساسية جلدية",
  "خشونة في الركبة — درجة أولى",
  "فيتامين د منخفض",
] as const;

export const TREATMENT_PLANS = [
  "مضاد حيوي لمدة خمسة أيام مع خافض حرارة عند اللزوم",
  "راحة وسوائل دافئة، ومتابعة بعد أسبوع",
  "علاج طبيعي ثلاث جلسات أسبوعيًا",
  "مكمل حديد يوميًا مع إعادة التحاليل بعد شهر",
  "استمرار العلاج الحالي بنفس الجرعة",
  "دهان موضعي مرتين يوميًا وتجنب المواد المهيجة",
  "تقليل الملح والمتابعة الشهرية",
] as const;

export const DOCTOR_NOTES = [
  "المريض متجاوب مع العلاج، الحالة مستقرة.",
  "يُنصح بإعادة التحاليل قبل الزيارة القادمة.",
  "لا توجد أعراض جانبية من الدواء السابق.",
  "تحسن ملحوظ منذ الزيارة الماضية.",
  "يحتاج متابعة دقيقة للضغط أسبوعيًا.",
] as const;

export const BOOKING_NOTES = [
  "حجز عن طريق الواتساب",
  "المريض طلب ميعاد صباحي",
  "تحويل من عيادة أخرى",
  "أول زيارة",
  "متابعة",
] as const;

export const CANCELLATION_REASONS = [
  "ظرف طارئ للمريض",
  "تم تأجيل الميعاد بناءً على طلب المريض",
  "الطبيب في مؤتمر",
  "المريض تحسن ولم يعد يحتاج الكشف",
] as const;

export const ADDRESSES = [
  "المعادي، القاهرة",
  "مدينة نصر، القاهرة",
  "المهندسين، الجيزة",
  "سموحة، الإسكندرية",
  "طنطا، الغربية",
  "الزقازيق، الشرقية",
  "أسيوط",
  "شبرا الخيمة، القليوبية",
  "6 أكتوبر، الجيزة",
  "بورسعيد",
] as const;

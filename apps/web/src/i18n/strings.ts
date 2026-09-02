import { DEFAULT_LOCALE, type Locale } from "./locale.ts";

/**
 * The string catalogue and the `t()` lookup (SCHEMA-DECISIONS.md D20).
 *
 * ## Arabic is the catalogue, not a translation of one
 *
 * `ar` is complete and `en` is empty. That is the agreed shape: the plumbing is what is expensive
 * to retrofit, the translations are not, and shipping an English catalogue nobody has reviewed
 * would be worse than shipping none — a half-translated interface reads as broken in a way that an
 * untranslated one does not.
 *
 * ## A missing string falls back to its key, visibly
 *
 * `t("nav.patients")` in English returns `nav.patients`. It does **not** fall back to the Arabic,
 * and that is deliberate: an Arabic string appearing inside an otherwise-English page looks like a
 * rendering bug and gets reported as one, while a dotted key is unmistakably "nobody has written
 * this yet". The failure should be legible to whoever sees it.
 *
 * Keys are dotted and grouped by surface. `TranslationKey` is derived from the Arabic catalogue,
 * so `t()` cannot be called with a key that does not exist — a typo is a compile error, not a
 * string that renders as itself in production.
 */

const AR = {
  "appointment.status.BOOKED": "محجوز",
  "appointment.status.CONFIRMED": "مؤكد",
  "appointment.status.ARRIVED": "وصل",
  "appointment.status.WAITING": "في الانتظار",
  "appointment.status.IN_CONSULTATION": "في الكشف",
  "appointment.status.COMPLETED": "مكتمل",
  "appointment.status.CANCELLED": "ملغي",
  "appointment.status.NO_SHOW": "لم يحضر",

  // ---- login -------------------------------------------------------------------------------
  "login.title": "تسجيل الدخول",
  "login.subtitle": "ادخل بياناتك للدخول إلى نظام العيادة",
  "login.phone.label": "رقم الموبايل",
  "login.phone.hint": "اكتب رقم الموبايل المسجّل — مثال: 01001234567",
  "login.password.label": "كلمة المرور",
  "login.submit": "دخول",
  "login.submitting": "جارٍ الدخول",

  // One message for a wrong password AND for an account that does not exist. The API returns the
  // same 401 for both on purpose; a distinct message here would hand back exactly what it hides.
  "login.error.invalid": "رقم الموبايل أو كلمة المرور غير صحيحة",
  "login.error.rateLimited": "محاولات دخول كثيرة. من فضلك انتظر ربع ساعة ثم حاول مرة أخرى، أو تواصل مع مسؤول العيادة",
  "login.error.network": "تعذّر الاتصال بالخادم. تحقّق من الاتصال ثم حاول مرة أخرى",
  "login.error.server": "حدث خطأ غير متوقع. حاول مرة أخرى",
  "login.error.phoneRequired": "اكتب رقم الموبايل",
  "login.error.passwordRequired": "اكتب كلمة المرور",
  "login.success": "تم تسجيل الدخول",

  // Plain text, not a link. There is no self-service reset yet: admin-initiated reset arrives
  // with the users screen in Phase 2, and the OTP path in D21 waits on WhatsApp in Phase 6. A
  // link to a flow that does not exist is worse than a sentence telling you who to ask.
  "login.forgotPassword": "نسيت كلمة المرور؟ تواصل مع مسؤول العيادة",

  "language.toggle.toEnglish": "EN",
  "language.toggle.toArabic": "ع",
  "language.toggle.label": "تغيير اللغة",
  // ---- shell -------------------------------------------------------------------------------
  "shell.nav.today": "اليوم",
  "shell.nav.appointments": "المواعيد",
  "shell.nav.queue": "قائمة الانتظار",
  "shell.nav.patients": "المرضى",
  "shell.nav.visits": "الكشوف",
  "shell.nav.payments": "المدفوعات",
  "shell.nav.reports": "التقارير",
  "shell.nav.schedules": "مواعيد الأطباء",
  "shell.nav.services": "الخدمات",
  "shell.nav.users": "المستخدمون",
  "shell.nav.settings": "إعدادات العيادة",
  "shell.nav.comingSoon": "قريبًا",
  "shell.nav.sectionLabel": "أقسام النظام",
  "shell.placeholder.title": "لا يوجد شيء هنا بعد",
  "shell.placeholder.body": "أقسام النظام قيد التطوير. هذه الشاشة تؤكّد أن تسجيل الدخول والتنقّل بين العيادات يعملان",

  // ---- schedule editor (Phase 2) -----------------------------------------------------------
  "schedules.title": "مواعيد عمل الأطباء",
  "schedules.subtitle": "أيام وساعات عمل كل طبيب، والاستثناءات",
  "schedules.doctor.label": "الطبيب",
  "schedules.loading": "جارٍ تحميل الجدول",
  "schedules.loadFailed": "تعذّر تحميل الجدول",
  "schedules.noDoctors.title": "لا يوجد أطباء",
  "schedules.noDoctors.body": "أضف طبيبًا أولًا لتحديد مواعيد عمله",

  "schedules.weekly.title": "الجدول الأسبوعي",
  "schedules.weekly.empty": "لا توجد مواعيد عمل محدّدة",
  "schedules.weekly.addDay": "أضف يوم عمل",
  "schedules.weekly.day": "اليوم",
  "schedules.weekly.from": "من",
  "schedules.weekly.to": "إلى",
  "schedules.weekly.remove": "احذف",
  "schedules.weekly.crossesMidnight": "ينتهي بعد منتصف الليل",
  "schedules.weekly.validFrom": "ساري من",
  "schedules.weekly.validTo": "ساري حتى",
  "schedules.weekly.validToOpen": "بدون نهاية",
  "schedules.weekly.save": "احفظ الجدول",
  "schedules.weekly.saved": "تم حفظ الجدول",
  "schedules.weekly.saveFailed": "تعذّر الحفظ",

  "schedules.breaks.title": "استراحات",
  "schedules.breaks.add": "أضف استراحة",
  "schedules.breaks.label": "الاسم",
  "schedules.breaks.labelPlaceholder": "استراحة",

  "schedules.exceptions.title": "أيام وأوقات غير متاحة",
  "schedules.exceptions.subtitle": "زيارة خارجية، مؤتمر، عملية، إجازة — أو ساعات إضافية في يوم محدّد",
  "schedules.exceptions.empty": "لا توجد أوقات غير متاحة",
  "schedules.exceptions.add": "أضف",
  "schedules.exceptions.date": "التاريخ",
  "schedules.exceptions.type": "النوع",
  "schedules.exceptions.scope": "النطاق",
  "schedules.exceptions.scope.doctor": "هذا الطبيب",
  "schedules.exceptions.scope.clinic": "العيادة كلها",
  "schedules.exceptions.wholeDay": "اليوم كله",
  "schedules.exceptions.reason": "السبب",
  "schedules.exceptions.remove": "احذف",
  "schedules.exceptions.removeFailed": "تعذّر الحذف",
  "schedules.exceptions.addFailed": "تعذّرت الإضافة",
  "schedules.exceptions.clinicWide": "العيادة كلها",
  "schedules.exceptions.type.BLOCKED": "غير متاح",
  "schedules.exceptions.type.HOLIDAY": "إجازة",
  "schedules.exceptions.type.EXTRA_AVAILABILITY": "ساعات إضافية",


  // ---- working-hours pattern (checkpoint 4, revised input model) ----------------------------
  "schedules.pattern.title": "ساعات العمل",
  "schedules.pattern.subtitle": "نمط أسبوعي بفترة سريان — يتكرر كل أسبوع حتى تغيّره",
  "schedules.pattern.hours": "الساعات",
  "schedules.pattern.validity": "فترة السريان",
  "schedules.pattern.daysOff": "الإجازة الأسبوعية",
  "schedules.pattern.daysOffHint": "اختر الأيام التي لا يعمل فيها الطبيب",
  "schedules.pattern.save": "احفظ ساعات العمل",
  "schedules.pattern.saved": "تم الحفظ",
  "schedules.pattern.applies": "سيُطبّق على {days} يوم",
  "schedules.pattern.keepsOverrides": "يوم له ساعات خاصة سيبقى كما هو:",
  "schedules.pattern.resetOverrides": "أعد ضبط الأيام ذات الساعات الخاصة أيضًا",
  "schedules.overrides.title": "أيام العمل",
  "schedules.overrides.subtitle": "غيّر ساعات يوم بعينه — كل أسبوع، أو مرة واحدة",
  "schedules.pattern.emptyWindow": "وقت البداية والنهاية متطابقان",
  "schedules.unsaved": "تغييرات غير محفوظة",

  // ---- weekly grid --------------------------------------------------------------------------
  "schedules.week.title": "الأسبوع",
  "schedules.week.prev": "الأسبوع السابق",
  "schedules.week.next": "الأسبوع التالي",
  "schedules.week.today": "هذا الأسبوع",
  "schedules.week.dayOff": "إجازة",
  "schedules.week.fullyBooked": "محجوز بالكامل",
  "schedules.week.appointments": "{n} موعد",
  "schedules.week.free": "{n} فراغ",
  "schedules.week.loadFailed": "تعذّر تحميل الأسبوع",

  // ---- export -------------------------------------------------------------------------------
  "schedules.export.print": "اطبع",
  "schedules.export.spreadsheet": "تصدير إلى Excel",
  "schedules.export.calendar": "التقويم",
  "schedules.export.filename": "مواعيد-العمل",

  "schedules.exceptions.reasonPlaceholder": "زيارة خارجية، مؤتمر، عملية…",

  // ---- the one question on a per-day row ----------------------------------------------------
  "schedules.day.recurring": "كل {weekday}",
  "schedules.day.onceOn": "مرة واحدة يوم",
  "schedules.day.onceFailed": "تعذّرت الإضافة",

  // ---- notifications -------------------------------------------------------------------------
  "notifications.title": "الإشعارات",
  "notifications.open": "الإشعارات",
  "notifications.empty": "لا توجد إشعارات",
  "notifications.markAllRead": "علّم الكل كمقروء",
  "notifications.unread": "غير مقروء",
  // ---- day view (Phase 2, final screen) -------------------------------------------------------
  "day.title": "يوم العيادة",
  "day.subtitle": "مواعيد طبيب واحد في يوم واحد",
  "day.doctor": "الطبيب",
  "day.date": "التاريخ",
  "day.prev": "اليوم السابق",
  "day.next": "اليوم التالي",
  "day.today": "اليوم",
  "day.loadFailed": "تعذّر تحميل اليوم",
  "day.notWorking.title": "الطبيب لا يعمل في هذا اليوم",
  "day.notWorking.body": "لا توجد ساعات عمل محدّدة لهذا اليوم — راجع إعدادات أوقات الدوام",
  "day.fullyBooked.title": "محجوز بالكامل",
  "day.fullyBooked.body": "الطبيب يعمل اليوم ولا توجد أوقات متاحة",
  "day.session": "فترة العمل",
  "day.crossesMidnight": "تمتد بعد منتصف الليل",
  "day.booked": "محجوز",
  "day.list.title": "مواعيد اليوم",
  "day.free": "متاح",
  "day.unavailable": "راحة أو وقت مغلق",
  "day.now": "الآن",
  "day.summary.appointments": "{n} موعد",
  "day.summary.free": "{n} فترة متاحة",
  "day.noDoctors": "لا يوجد أطباء",

  "notifications.sound.on": "الصوت مفعّل",
  "notifications.sound.off": "الصوت متوقف",
  "notifications.sound.blocked": "المتصفح منع الصوت — اضغط لتفعيله",
  "notifications.sound.enable": "فعّل",
  "notifications.kind.APPOINTMENT_BOOKED": "حجز جديد",
  "notifications.kind.APPOINTMENT_CANCELLED": "إلغاء موعد",
  "notifications.kind.APPOINTMENT_RESCHEDULED": "تغيير موعد",
  "notifications.source.WHATSAPP": "واتساب",
  "notifications.source.RECEPTION": "الاستقبال",
  "notifications.source.DOCTOR": "الطبيب",
  "notifications.source.ONLINE": "الموقع",
  "notifications.source.WALK_IN": "بدون موعد",

  "schedules.settings.open": "إعدادات أوقات الدوام",
  "schedules.settings.close": "إعدادات أوقات الدوام",
  "schedules.settings.firstTime": "لم تُحدَّد ساعات عمل بعد — ابدأ من هنا",
  "schedules.export.calendarFile": "تصدير للتقويم",

  "schedules.weekday.0": "الأحد",
  "schedules.weekday.1": "الاثنين",
  "schedules.weekday.2": "الثلاثاء",
  "schedules.weekday.3": "الأربعاء",
  "schedules.weekday.4": "الخميس",
  "schedules.weekday.5": "الجمعة",
  "schedules.weekday.6": "السبت",

  "common.add": "أضف",
  "shell.logout": "تسجيل الخروج",
  "shell.switchClinic": "تغيير العيادة",
  "shell.switchClinic.failed": "تعذّر تغيير العيادة. حاول مرة أخرى",
  "shell.role.OWNER": "مالك",
  "shell.role.ADMIN": "مسؤول",
  "shell.role.DOCTOR": "طبيب",
  "shell.role.RECEPTIONIST": "استقبال",

  "common.close": "إغلاق",
  "common.cancel": "إلغاء",
  "common.confirm": "تأكيد",
  "common.loading": "جارٍ التحميل",
  "common.search": "بحث",
  "common.required": "مطلوب",

  // ---- the queue ---------------------------------------------------------------------------
  // PHASE-3.md checkpoint 5. Reception's screen for the whole day.
  "queue.title": "طابور اليوم",
  "queue.subtitle": "المرضى الموجودون في العيادة الآن",
  "queue.empty.title": "لا أحد في الطابور",
  "queue.empty.body": "المرضى يظهرون هنا بعد تسجيل الوصول",
  "queue.loadFailed": "تعذّر تحميل الطابور",
  "transfer.badge.pending": "طلب تحويل إلى {doctor}",
  "transfer.badge.waiting": "منذ {minutes} دقيقة",
  "transfer.badge.title": "بانتظار رد {doctor} — المريض ما زال في قائمة طبيبه الحالي",
  "transfer.action": "تحويل إلى طبيب آخر",
  "transfer.request.title": "تحويل المريض",
  "transfer.request.description": "تحويل متابعة {patient} إلى طبيب آخر. يبقى الموعد الحالي في قائمة الطبيب الحالي.",
  "transfer.request.toDoctor": "الطبيب المستقبِل",
  "transfer.request.pickDoctor": "اختر طبيبًا",
  "transfer.request.reason": "السبب (اختياري)",
  "transfer.request.reasonHint": "يساعد الطبيب على الرد بسرعة.",
  "transfer.request.submit": "إرسال الطلب",
  "transfer.cancel": "إلغاء",
  "transfer.working": "جارٍ…",
  "transfer.pending.title": "طلبات التحويل المعلّقة",
  "transfer.pending.subtitle": "لا يوجد وقت انتهاء — إن طال الانتظار، اذهب إلى الطبيب.",
  "transfer.pending.fromTo": "من {from} إلى {to}",
  "transfer.pending.reason": "السبب",
  "transfer.pending.awaiting": "بانتظار رد الطبيب المستقبِل.",
  "transfer.decide.note": "ملاحظة القرار",
  "transfer.decide.noteHint": "مطلوبة عند الرفض: الاستقبال يحتاج أن يعرف هل يجرب طبيبًا آخر أم يأتي إليك.",
  "transfer.decide.accept": "قبول",
  "transfer.decide.reject": "رفض",
  "transfer.sent": "أُرسل طلب التحويل.",
  "transfer.accepted": "تم قبول التحويل.",
  "transfer.rejected": "تم رفض التحويل.",
  "transfer.rejectedBanner": "رُفض تحويل {patient} إلى {doctor}: {reason}",
  "transfer.rejectedBanner.dismiss": "تم",
  "booking.action": "موعد جديد",
  "booking.title": "حجز موعد",
  "booking.description": "ابحث عن المريض، اختر الخدمة والتاريخ، ثم اختر وقتًا من المتاح.",
  "booking.patient": "المريض",
  "booking.patient.hint": "بالاسم أو رقم الهاتف. قد يشترك مريضان في رقم واحد — تحقّق قبل الاختيار.",
  "booking.search": "بحث",
  "booking.changePatient": "تغيير",
  "booking.doctor": "الطبيب",
  "booking.service": "الخدمة",
  "booking.pickService": "اختر خدمة",
  "booking.minutesSuffix": " دقيقة",
  "booking.date": "التاريخ",
  "booking.slots": "الأوقات المتاحة",
  "booking.pickFirst": "اختر الطبيب والخدمة أولًا.",
  "booking.noSlots": "لا توجد أوقات متاحة في هذا اليوم.",
  "booking.needPatient": "اختر المريض قبل الحجز.",
  "booking.booked": "تم حجز الموعد.",
  "booking.rescheduled": "تم نقل الموعد.",
  "booking.reschedule": "نقل الموعد",
  "booking.reschedule.title": "نقل الموعد إلى وقت آخر",
  "queue.retry": "حاول مرة أخرى",
  "queue.waitingFor": "منتظر منذ {minutes} دقيقة",
  "queue.notArrived": "لم يصل بعد",
  "queue.walkIn": "بدون موعد",
  // Insurance at the desk (PHASE-3.md Q18). Three states on purpose: an expired policy and no
  // policy at all are different conversations, and the desk is where reception has them.
  "queue.cover.covered": "مؤمَّن",
  "queue.cover.lapsed": "انتهت التغطية",
  "queue.cover.none": "بدون تأمين",
  "queue.scheduledAt": "الموعد {time}",
  "queue.noDoctor": "بدون طبيب محدد",

  // The four moves. Verbs, because each one is a button a receptionist presses.
  "queue.action.checkIn": "سجّل الوصول",
  "queue.action.start": "ابدأ الكشف",
  "queue.action.complete": "أنهِ الكشف",
  "queue.action.noShow": "لم يحضر",
  "queue.action.working": "جارٍ…",

  // Refusals, written for a receptionist. Q2: the actor and the new state, never a status code —
  // "ILLEGAL_TRANSITION from IN_CONSULTATION" is true and useless at a reception desk.
  // Each says what is now true of the patient, in the words reception would use. Deliberately
  // NOT "{actor} moved it": `movedBy` is a user id, the doctors list carries no user id, and
  // saying "Dr Hisham started the consultation" when a receptionist clicked start would attribute
  // the action to the wrong person. Naming the doctor the patient is *with* is both human and true.
  "queue.moved.ARRIVED": "هذا المريض سجّل وصوله بالفعل",
  "queue.moved.WAITING": "هذا المريض في الانتظار بالفعل",
  "queue.moved.IN_CONSULTATION": "المريض الآن في الكشف مع {doctor}",
  "queue.moved.COMPLETED": "انتهى كشف هذا المريض بالفعل",
  "queue.moved.CANCELLED": "هذا الموعد ملغي",
  "queue.moved.NO_SHOW": "هذا المريض مسجّل أنه لم يحضر",
  "queue.moved.BOOKED": "هذا الموعد رجع إلى: محجوز",
  "queue.moved.CONFIRMED": "هذا الموعد مؤكد ولم يسجّل وصوله بعد",
  "queue.refusal.movedOn.plain": "شخص آخر عدّل هذا المريض. تم تحديث الشاشة",
  "queue.refusal.refusedPlain": "لا يمكن تنفيذ هذا الإجراء على هذا المريض الآن",
  "queue.refusal.gone": "هذا الموعد لم يعد موجودًا",
  "queue.refusal.error": "تعذّر تنفيذ الإجراء. حاول مرة أخرى",
  "queue.refusal.suffix": "تم تحديث الشاشة",

  // The no-show list. Q8: it proposes, a human confirms. Never automatic.
  "queue.noShow.title": "مرضى لم يحضروا؟",
  "queue.noShow.subtitle": "مضى وقت السماح ولم يسجّلوا الوصول. راجع كل حالة قبل التأكيد",
  "queue.noShow.empty": "لا توجد حالات تحتاج مراجعة",
  "queue.noShow.since": "كان يمكن تسجيله منذ {time}",
  "queue.noShow.confirm": "أكّد: لم يحضر",
  "queue.noShow.warning": "تأكد أن المريض ليس في صالة الانتظار قبل التأكيد",

  // ---- appointment detail panel (Phase 4) ---------------------------------------------------
  "detail.title": "تفاصيل الموعد",
  "detail.loadFailed": "تعذّر تحميل التفاصيل",
  "detail.service": "الخدمة",
  "detail.doctor": "الطبيب",
  "detail.complaint": "الشكوى",
  "detail.contact": "بيانات التواصل",
  "detail.phone": "الموبايل",
  "detail.phone2": "رقم آخر",
  "detail.address": "العنوان",
  "detail.payment": "الدفع",
  "detail.payment.none": "لا يوجد سجل دفع",
  "detail.payment.due": "المستحق",
  "detail.payment.paid": "المدفوع",
  "detail.actions": "إجراءات",
  "detail.cancelReason": "سبب الإلغاء",
  "detail.cancelReason.placeholder": "اكتب السبب — مطلوب",
  "detail.cancel": "ألغِ الموعد",
  "detail.cancelled": "تم إلغاء الموعد",
  "detail.cancelFailed": "تعذّر الإلغاء",
  "detail.reschedule.note": "تغيير الموعد أو الخدمة يمر بنفس محرّك المواعيد ونفس قيد منع الحجز المزدوج",
  "detail.clinical": "الملخص الطبي",
  "detail.age": "السن",
  "detail.allergies": "الحساسية",
  "detail.allergies.none": "لا توجد حساسية معروفة — روجعت في",
  "detail.allergies.unknown": "لم تُسجَّل الحساسية بعد",
  "detail.medication": "الأدوية الحالية",
  "detail.medication.none": "لا توجد روشتات مسجّلة",
  "detail.medication.from": "من روشتة",
  "detail.plans": "خطط العلاج",
  "detail.visits": "زيارات سابقة",
  "detail.visits.none": "لا توجد زيارات",
  "detail.history": "السجل الكامل",
  "detail.history.locked": "السجل الكامل يفتح عندما يكون المريض معك — بعد تسجيل الوصول",
  "detail.history.none": "لا يوجد سجل",
  "detail.diagnosis": "التشخيص",
} as const satisfies Record<string, string>;

export type TranslationKey = keyof typeof AR;

/**
 * Catalogues by locale. `en` is intentionally empty — see the note above. Typed as a partial map so
 * that adding an English string later is an ordinary edit rather than a change of shape.
 */
/**
 * English, for the login screen only.
 *
 * Deliberately partial. The language toggle on the login page would otherwise render raw keys —
 * `login.title` instead of a heading — and a switcher that produces keys is worse than no switcher.
 * So the screen that has the toggle is translated, and nothing else is, and this comment is the
 * record of that being a decision rather than an unfinished job.
 *
 * **Adding a toggle to any other screen means translating that screen first.** The test in
 * `test/unit/web-locale.spec.ts` asserts exactly which keys English has, so extending it is a
 * deliberate act with a failing test in the way.
 */
const EN: Partial<Record<TranslationKey, string>> = {
  "login.title": "Sign in",
  "login.subtitle": "Enter your details to access the clinic system",
  "login.phone.label": "Mobile number",
  "login.phone.hint": "Enter your registered mobile number — for example 01001234567",
  "login.password.label": "Password",
  "login.submit": "Sign in",
  "login.submitting": "Signing in",

  // One message for a wrong password AND for an account that does not exist, in both languages.
  "login.error.invalid": "The mobile number or password is incorrect",
  "login.error.rateLimited":
    "Too many sign-in attempts. Please wait fifteen minutes and try again, or contact your clinic administrator",
  "login.error.network": "Could not reach the server. Check your connection and try again",
  "login.error.server": "Something went wrong. Please try again",
  "login.error.phoneRequired": "Enter your mobile number",
  "login.error.passwordRequired": "Enter your password",
  "login.success": "Signed in",
  "login.forgotPassword": "Forgotten your password? Contact your clinic administrator",

  "language.toggle.toEnglish": "EN",
  "language.toggle.toArabic": "ع",
  "language.toggle.label": "Change language",
  "shell.nav.today": "Today",
  "shell.nav.appointments": "Appointments",
  "shell.nav.queue": "Waiting list",
  "shell.nav.patients": "Patients",
  "shell.nav.visits": "Visits",
  "shell.nav.payments": "Payments",
  "shell.nav.reports": "Reports",
  "shell.nav.schedules": "Doctor schedules",
  "shell.nav.services": "Services",
  "shell.nav.users": "Users",
  "shell.nav.settings": "Clinic settings",
  "shell.nav.comingSoon": "Soon",
  "shell.nav.sectionLabel": "Sections",
  "shell.placeholder.title": "Nothing here yet",
  "shell.placeholder.body": "The sections are still being built. This screen confirms that signing in and switching between clinics both work",
  "shell.logout": "Sign out",
  "shell.switchClinic": "Change clinic",
  "shell.switchClinic.failed": "Could not change clinic. Please try again",
  "shell.role.OWNER": "Owner",
  "shell.role.ADMIN": "Administrator",
  "shell.role.DOCTOR": "Doctor",
  "shell.role.RECEPTIONIST": "Reception",

  "common.add": "Add",
  "common.close": "Close",
  "common.cancel": "Cancel",
  "common.confirm": "Confirm",
  "common.loading": "Loading",
  "common.search": "Search",
  "common.required": "Required",

  // ---- the queue ---------------------------------------------------------------------------
  "queue.title": "Today's queue",
  "queue.subtitle": "Patients in the clinic right now",
  "queue.empty.title": "Nobody in the queue",
  "queue.empty.body": "Patients appear here once they are checked in",
  "queue.loadFailed": "Could not load the queue",
  "transfer.badge.pending": "Transfer requested — {doctor}",
  "transfer.badge.waiting": "{minutes} min",
  "transfer.badge.title": "Waiting for {doctor} to answer — the patient stays in their current doctor's queue",
  "transfer.action": "Transfer to another doctor",
  "transfer.request.title": "Transfer patient",
  "transfer.request.description": "Hand {patient}'s care to another doctor. The current appointment stays in the original doctor's queue.",
  "transfer.request.toDoctor": "Receiving doctor",
  "transfer.request.pickDoctor": "Choose a doctor",
  "transfer.request.reason": "Reason (optional)",
  "transfer.request.reasonHint": "Helps the doctor answer quickly.",
  "transfer.request.submit": "Send request",
  "transfer.cancel": "Cancel",
  "transfer.working": "Working…",
  "transfer.pending.title": "Pending transfer requests",
  "transfer.pending.subtitle": "There is no timeout — if it has sat a while, go and ask.",
  "transfer.pending.fromTo": "from {from} to {to}",
  "transfer.pending.reason": "Reason",
  "transfer.pending.awaiting": "Waiting for the receiving doctor to answer.",
  "transfer.decide.note": "Decision note",
  "transfer.decide.noteHint": "Required when rejecting: reception needs to know whether to try another doctor or come and find you.",
  "transfer.decide.accept": "Accept",
  "transfer.decide.reject": "Reject",
  "transfer.sent": "Transfer request sent.",
  "transfer.accepted": "Transfer accepted.",
  "transfer.rejected": "Transfer rejected.",
  "transfer.rejectedBanner": "{doctor} rejected the transfer of {patient}: {reason}",
  "transfer.rejectedBanner.dismiss": "Got it",
  "booking.action": "New appointment",
  "booking.title": "Book an appointment",
  "booking.description": "Find the patient, choose a service and date, then pick a free time.",
  "booking.patient": "Patient",
  "booking.patient.hint": "By name or phone. Two patients can share one number — check before choosing.",
  "booking.search": "Search",
  "booking.changePatient": "Change",
  "booking.doctor": "Doctor",
  "booking.service": "Service",
  "booking.pickService": "Choose a service",
  "booking.minutesSuffix": " min",
  "booking.date": "Date",
  "booking.slots": "Available times",
  "booking.pickFirst": "Choose a doctor and a service first.",
  "booking.noSlots": "No free times on this day.",
  "booking.needPatient": "Choose the patient before booking.",
  "booking.booked": "Appointment booked.",
  "booking.rescheduled": "Appointment moved.",
  "booking.reschedule": "Reschedule",
  "booking.reschedule.title": "Move this appointment",
  "queue.retry": "Try again",
  "queue.waitingFor": "Waiting {minutes} min",
  "queue.notArrived": "Not arrived yet",
  "queue.walkIn": "Walk-in",
  "queue.cover.covered": "Covered",
  "queue.cover.lapsed": "Cover lapsed",
  "queue.cover.none": "No insurance",
  "queue.scheduledAt": "Appointment {time}",
  "queue.noDoctor": "No doctor assigned",

  "queue.action.checkIn": "Check in",
  "queue.action.start": "Start consultation",
  "queue.action.complete": "Complete",
  "queue.action.noShow": "No-show",
  "queue.action.working": "Working…",

  "queue.moved.ARRIVED": "This patient is already checked in",
  "queue.moved.WAITING": "This patient is already waiting",
  "queue.moved.IN_CONSULTATION": "This patient is now in consultation with {doctor}",
  "queue.moved.COMPLETED": "This patient's consultation is already finished",
  "queue.moved.CANCELLED": "This appointment is cancelled",
  "queue.moved.NO_SHOW": "This patient is recorded as a no-show",
  "queue.moved.BOOKED": "This appointment is back to booked",
  "queue.moved.CONFIRMED": "This appointment is confirmed and not checked in yet",
  "queue.refusal.movedOn.plain": "Somebody else changed this patient. The screen has been updated",
  "queue.refusal.refusedPlain": "That action is not possible for this patient right now",
  "queue.refusal.gone": "This appointment no longer exists",
  "queue.refusal.error": "The action could not be completed. Try again",
  "queue.refusal.suffix": "the screen has been updated",

  "queue.noShow.title": "Patients who may not have come?",
  "queue.noShow.subtitle": "Past the grace period with no check-in. Review each one before confirming",
  "queue.noShow.empty": "Nothing needs reviewing",
  "queue.noShow.since": "Could have been marked since {time}",
  "queue.noShow.confirm": "Confirm: no-show",
  "queue.noShow.warning": "Check the patient is not in the waiting room before confirming",

  // ---- appointment detail panel (Phase 4) ---------------------------------------------------
  "detail.title": "Appointment detail",
  "detail.loadFailed": "Could not load the details",
  "detail.service": "Service",
  "detail.doctor": "Doctor",
  "detail.complaint": "Complaint",
  "detail.contact": "Contact details",
  "detail.phone": "Mobile",
  "detail.phone2": "Other number",
  "detail.address": "Address",
  "detail.payment": "Payment",
  "detail.payment.none": "No payment recorded",
  "detail.payment.due": "Due",
  "detail.payment.paid": "Paid",
  "detail.actions": "Actions",
  "detail.cancelReason": "Reason for cancelling",
  "detail.cancelReason.placeholder": "Type the reason — required",
  "detail.cancel": "Cancel appointment",
  "detail.cancelled": "Appointment cancelled",
  "detail.cancelFailed": "Could not cancel",
  "detail.reschedule.note": "Rescheduling and changing service both go through the same slot engine and the same double-booking constraint",
  "detail.clinical": "Clinical summary",
  "detail.age": "Age",
  "detail.allergies": "Allergies",
  "detail.allergies.none": "No known allergies — reviewed",
  "detail.allergies.unknown": "Allergies not yet recorded",
  "detail.medication": "Current medication",
  "detail.medication.none": "No prescriptions recorded",
  "detail.medication.from": "from prescription",
  "detail.plans": "Treatment plans",
  "detail.visits": "Recent visits",
  "detail.visits.none": "No visits",
  "detail.history": "Full record",
  "detail.history.locked": "The full record opens once the patient is with you — after check-in",
  "detail.history.none": "No record",
  "detail.diagnosis": "Diagnosis",

  "appointment.status.BOOKED": "Booked",
  "appointment.status.CONFIRMED": "Confirmed",
  "appointment.status.ARRIVED": "Arrived",
  "appointment.status.WAITING": "Waiting",
  "appointment.status.IN_CONSULTATION": "In consultation",
  "appointment.status.COMPLETED": "Completed",
  "appointment.status.CANCELLED": "Cancelled",
  "appointment.status.NO_SHOW": "Did not attend",

  "schedules.title": "Doctor working hours",
  "schedules.subtitle": "Each doctor's working days and hours, and the exceptions",
  "schedules.doctor.label": "Doctor",
  "schedules.loading": "Loading the schedule",
  "schedules.loadFailed": "Could not load the schedule",
  "schedules.noDoctors.title": "No doctors",
  "schedules.noDoctors.body": "Add a doctor first to set their working hours",
  "schedules.unsaved": "Unsaved changes",

  "schedules.settings.open": "Working-hours settings",
  "schedules.settings.close": "Working-hours settings",
  "schedules.settings.firstTime": "No working hours set yet - start here",

  "schedules.pattern.title": "Working hours",
  "schedules.pattern.subtitle": "A weekly pattern with a validity period - it repeats every week until you change it",
  "schedules.pattern.hours": "Hours",
  "schedules.pattern.validity": "Validity period",
  "schedules.pattern.daysOff": "Weekly day off",
  "schedules.pattern.daysOffHint": "Choose the days the doctor does not work",
  "schedules.pattern.save": "Save working hours",
  "schedules.pattern.saved": "Saved",
  "schedules.pattern.applies": "Will apply to {days} days",
  "schedules.pattern.keepsOverrides": "A day with its own hours will stay as it is:",
  "schedules.pattern.resetOverrides": "Reset the days with their own hours too",
  "schedules.pattern.emptyWindow": "The start and end times are the same",

  "schedules.overrides.title": "Working days",
  "schedules.overrides.subtitle": "Change the hours of one day - every week, or just once",
  "schedules.day.recurring": "Every {weekday}",
  "schedules.day.onceOn": "Once on",
  "schedules.day.onceFailed": "Could not add it",

  "schedules.weekly.title": "Weekly schedule",
  "schedules.weekly.empty": "No working hours set",
  "schedules.weekly.addDay": "Add a working day",
  "schedules.weekly.day": "Day",
  "schedules.weekly.from": "From",
  "schedules.weekly.to": "To",
  "schedules.weekly.remove": "Remove",
  "schedules.weekly.crossesMidnight": "Ends after midnight",
  "schedules.weekly.validFrom": "Valid from",
  "schedules.weekly.validTo": "Valid until",
  "schedules.weekly.validToOpen": "No end date",
  "schedules.weekly.save": "Save the schedule",
  "schedules.weekly.saved": "Schedule saved",
  "schedules.weekly.saveFailed": "Could not save",

  "schedules.breaks.title": "Breaks",
  "schedules.breaks.add": "Add a break",
  "schedules.breaks.label": "Name",
  "schedules.breaks.labelPlaceholder": "Break",

  // "Unavailable", never "break": an exception is just as often a conference or an operation.
  "schedules.exceptions.title": "Unavailable days and times",
  "schedules.exceptions.subtitle": "An external visit, a conference, an operation, leave - or extra hours on a particular day",
  "schedules.exceptions.empty": "No unavailable times",
  "schedules.exceptions.add": "Add",
  "schedules.exceptions.date": "Date",
  "schedules.exceptions.type": "Type",
  "schedules.exceptions.scope": "Applies to",
  "schedules.exceptions.scope.doctor": "This doctor",
  "schedules.exceptions.scope.clinic": "The whole clinic",
  "schedules.exceptions.wholeDay": "All day",
  "schedules.exceptions.reason": "Reason",
  "schedules.exceptions.reasonPlaceholder": "External visit, conference, operation...",
  "schedules.exceptions.remove": "Remove",
  "schedules.exceptions.removeFailed": "Could not remove it",
  "schedules.exceptions.addFailed": "Could not add it",
  "schedules.exceptions.clinicWide": "The whole clinic",
  "schedules.exceptions.type.BLOCKED": "Unavailable",
  "schedules.exceptions.type.HOLIDAY": "Holiday",
  "schedules.exceptions.type.EXTRA_AVAILABILITY": "Extra hours",

  "schedules.week.title": "Week",
  "schedules.week.prev": "Previous week",
  "schedules.week.next": "Next week",
  "schedules.week.today": "This week",
  "schedules.week.dayOff": "Day off",
  "schedules.week.fullyBooked": "Fully booked",
  "schedules.week.appointments": "{n} appointments",
  "schedules.week.free": "{n} free",
  "schedules.week.loadFailed": "Could not load the week",

  "schedules.export.print": "Print",
  "schedules.export.spreadsheet": "Export to Excel",
  "schedules.export.calendar": "Calendar",
  "schedules.export.calendarFile": "Export to calendar",
  "schedules.export.filename": "working-hours",

  // Sunday is 0, matching JavaScript's getDay() and the weekday column in schedule_templates.
  "schedules.weekday.0": "Sunday",
  "schedules.weekday.1": "Monday",
  "schedules.weekday.2": "Tuesday",
  "schedules.weekday.3": "Wednesday",
  "schedules.weekday.4": "Thursday",
  "schedules.weekday.5": "Friday",
  "schedules.weekday.6": "Saturday",

  "notifications.title": "Notifications",
  "notifications.open": "Notifications",
  "notifications.empty": "No notifications",
  "notifications.markAllRead": "Mark all as read",
  "notifications.unread": "Unread",
  "notifications.sound.on": "Sound on",
  "notifications.sound.off": "Sound off",
  "notifications.sound.blocked": "The browser blocked the sound - click to enable it",
  "notifications.sound.enable": "Enable",
  "notifications.kind.APPOINTMENT_BOOKED": "New booking",
  "notifications.kind.APPOINTMENT_CANCELLED": "Appointment cancelled",
  "notifications.kind.APPOINTMENT_RESCHEDULED": "Appointment moved",
  "notifications.source.WHATSAPP": "WhatsApp",
  "notifications.source.RECEPTION": "Reception",
  "notifications.source.DOCTOR": "Doctor",
  "notifications.source.ONLINE": "Website",
  "notifications.source.WALK_IN": "Walk-in",

  "day.title": "Clinic day",
  "day.subtitle": "One doctor's appointments on one day",
  "day.doctor": "Doctor",
  "day.date": "Date",
  "day.prev": "Previous day",
  "day.next": "Next day",
  "day.today": "Today",
  "day.loadFailed": "Could not load the day",
  "day.notWorking.title": "The doctor does not work on this day",
  "day.notWorking.body": "No working hours are set for this day - check the working-hours settings",
  "day.fullyBooked.title": "Fully booked",
  "day.fullyBooked.body": "The doctor works today and has no times left",
  "day.session": "Working session",
  "day.crossesMidnight": "Runs past midnight",
  "day.booked": "Booked",
  "day.list.title": "The day's appointments",
  "day.free": "Free",
  "day.unavailable": "Break or closed",
  "day.now": "Now",
  "day.summary.appointments": "{n} appointments",
  "day.summary.free": "{n} free periods",
  "day.noDoctors": "No doctors",
};

const CATALOGUES: Record<Locale, Partial<Record<TranslationKey, string>>> = {
  ar: AR,
  en: EN,
};

/**
 * Looks up a string for a locale, falling back to the key itself.
 *
 * There is deliberately no fallback *through* Arabic: a missing English string renders as
 * `nav.patients`, not as Arabic text inside an English page.
 */
export function translate(locale: Locale, key: TranslationKey): string {
  return CATALOGUES[locale][key] ?? key;
}

/**
 * Binds a locale, giving the `t()` the components call. The React context that supplies this
 * arrives with the authenticated shell; until then callers bind it explicitly.
 */
export function translatorFor(locale: Locale): (key: TranslationKey) => string {
  return (key) => translate(locale, key);
}

/** The Arabic translator, for code that runs before a locale has been resolved. */
export const t = translatorFor(DEFAULT_LOCALE);

/**
 * Which keys a locale is missing. Used by the catalogue-completeness test, and the honest way to
 * answer "how translated is the English interface" — currently: not at all, by decision.
 */
export function missingKeys(locale: Locale): TranslationKey[] {
  const catalogue = CATALOGUES[locale];
  return (Object.keys(AR) as TranslationKey[]).filter((key) => catalogue[key] === undefined);
}

export const ALL_TRANSLATION_KEYS = Object.keys(AR) as readonly TranslationKey[];

// The demo's roles and scenarios, against the seeded review build only: reception in Arabic, the doctor and the owner in English.
// Each specialty's middle minute is its own instrument on the visit screen; every scenario follows the general tour's arc.
import { choose, click, type, wait } from "./stage.mjs";

export const HOLD_MS = 3000;
const SEED_PASSWORD = "dev-only-not-a-real-password";

export const PHONES = {
  nileReception: "01005551003", nileOwner: "01005551001", hisham: "01005551004", dina: "01001234567", obgyn: "01005551005",
  ophthalmology: "01005551006", dentist: "01005551007", nutrition: "01005551008", ent: "01005551009",
  shifaReception: "01115552002", shifaOwner: "01115552001",
};

export async function signedInState(browser, newContext, base, phone, english) {
  const context = await newContext(browser, {});
  const page = await context.newPage();
  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  await page.locator('input[type="tel"]').first().fill(phone);
  await page.locator('input[type="password"]').first().fill(SEED_PASSWORD);
  await page.getByTestId("remember-me").check();
  await page.locator('button[type="submit"]').first().click();
  await page.locator('input[type="password"]').waitFor({ state: "detached" });
  await page.waitForLoadState("networkidle");
  if (english) {
    await page.locator('button[lang="en"]').filter({ visible: true }).first().click();
    await page.waitForFunction(() => document.documentElement.lang === "en");
  }
  await page.waitForLoadState("networkidle");
  const state = await context.storageState();
  await context.close();
  return state;
}

const dwell = (take, id) => { take.shot(id); return wait(HOLD_MS); };
const settle = async (page) => { await page.waitForLoadState("networkidle"); await wait(500); };
const go = async (page, path) => {
  await page.evaluate((to) => { history.pushState({}, "", to); dispatchEvent(new PopStateEvent("popstate")); }, path);
  await settle(page);
};

export async function receptionCheckIn(page, take, { doctorName, patient, walkIn }) {
  await dwell(take, "reception-queue");
  if (!walkIn) return checkInBooked(page, take, doctorName, null);
  take.shot("reception-walk-in");
  await click(page, page.getByTestId("queue-book"));
  await click(page, page.getByRole("button", { name: "مريض جديد" }));
  const form = page.getByRole("dialog").last();
  await type(page, form.getByLabel("الاسم بالعربية"), patient.name);
  await type(page, form.getByLabel("رقم الهاتف"), patient.phone);
  const selects = form.locator("select");
  await choose(page, selects.nth(0), { index: 14 });
  await choose(page, selects.nth(1), { index: 5 });
  await choose(page, selects.nth(2), { value: patient.year });
  await choose(page, selects.nth(3), patient.sex);
  await click(page, form.getByRole("button", { name: "حفظ" }));
  await settle(page);
  const booking = page.getByRole("dialog").last();
  const doctor = booking.getByLabel("الطبيب");
  await doctor.locator("option", { hasText: doctorName }).first().waitFor({ state: "attached" });
  const value = await doctor.locator("option", { hasText: doctorName }).first().getAttribute("value");
  await choose(page, doctor, value);
  const service = booking.getByLabel("الخدمة");
  if (await service.locator("option").count() > 1) await choose(page, service, { index: 1 });
  await settle(page);
  const slot = booking.getByRole("button", { name: /\d{1,2}:\d{2}/ }).first();
  const booked = await slot.isVisible().catch(() => false);
  if (booked) { take.shot("reception-slot"); await wait(1200); await click(page, slot); await settle(page); }
  else await click(page, booking.getByRole("button", { name: "إلغاء" }));
  return checkInBooked(page, take, doctorName, booked ? patient.name : null);
}

async function checkInBooked(page, take, doctorName, patientName) {
  const filter = page.getByTestId("queue-doctor-filter");
  const own = await filter.locator("option").evaluateAll((options, name) => options.find((o) => o.textContent.includes(name))?.value, doctorName);
  if (own !== undefined) await choose(page, filter, own);
  const rows = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: "سجّل الوصول" }) });
  const checkIn = (patientName === null ? rows : rows.filter({ hasText: patientName })).getByRole("button", { name: "سجّل الوصول" }).first();
  take.shot("reception-check-in");
  if (!(await checkIn.waitFor({ timeout: 5000 }).then(() => true, () => false))) {
    console.log(`  no booking left to check in for ${doctorName}`);
    await wait(HOLD_MS);
    return { walkIn: false };
  }
  await click(page, checkIn);
  await settle(page);
  await wait(HOLD_MS);
  return { walkIn: patientName !== null };
}

export async function doctorOpensNext(page, take) {
  await dwell(take, "doctor-home");
  const name = (await page.getByTestId("home-doctor-next-name").textContent())?.trim() ?? "";
  take.shot("doctor-start-visit");
  await click(page, page.getByTestId("home-doctor-next"));
  await page.waitForURL(/\/visits\//);
  await settle(page);
  await wait(1200);
  return name;
}

export async function doctorOpensFromQueue(page, take, patientName) {
  await dwell(take, "doctor-home");
  await click(page, page.getByTestId("home-quick-queue"));
  await page.waitForURL(/\/queue/);
  await settle(page);
  const row = page.getByRole("listitem").filter({ hasText: patientName }).filter({ has: page.getByRole("button", { name: "Start consultation" }) }).first();
  await row.waitFor();
  await dwell(take, "doctor-queue");
  take.shot("doctor-start-visit");
  await click(page, row.getByRole("button", { name: "Start consultation" }));
  await page.waitForURL(/\/visits\//);
  await settle(page);
  await wait(1200);
  return patientName;
}

export async function doctorNotes(page, take, notes) {
  take.shot("doctor-notes");
  await type(page, page.getByLabel("Complaint", { exact: true }), notes.complaint);
  await type(page, page.getByLabel("Examination", { exact: true }), notes.examination);
  await type(page, page.getByLabel("Diagnosis", { exact: true }), notes.diagnosis);
  await wait(HOLD_MS);
}

export async function doctorPrescribes(page, take, rx) {
  take.shot("doctor-prescription");
  const card = page.getByTestId("prescription");
  await click(page, card.getByRole("button", { name: "Add a medication" }));
  await type(page, card.getByRole("combobox", { name: "Medication" }).last(), rx.search);
  const option = page.getByTestId("drug-options").getByRole("option").first();
  await option.waitFor();
  await page.mouse.move(...(await centre(option)), { steps: 18 });
  await wait(300);
  await option.dispatchEvent("mousedown");
  await wait(400);
  await type(page, card.getByRole("textbox", { name: /^Dose/ }).last(), "1");
  await choose(page, card.getByRole("combobox", { name: /^Dose unit/ }).last(), "TABLET");
  await type(page, card.getByRole("textbox", { name: /^Frequency/ }).last(), String(rx.perDay));
  await choose(page, card.getByRole("combobox", { name: /^Frequency/ }).last(), "PER_DAY");
  await type(page, card.getByRole("textbox", { name: /^Duration/ }).last(), String(rx.days));
  await choose(page, card.getByRole("combobox", { name: /^Duration unit/ }).last(), "DAYS");
  await click(page, card.getByRole("button", { name: "Save prescription" }));
  await settle(page);
  await wait(HOLD_MS);
}

export async function doctorEndsWithFollowUp(page, take, days) {
  take.shot("doctor-follow-up");
  const card = page.getByTestId("visit-follow-up");
  await choose(page, card.getByLabel("Follow-up", { exact: true }), "INTERVAL");
  await type(page, card.getByLabel("Days", { exact: true }), String(days));
  take.shot("doctor-end-visit");
  await click(page, page.getByTestId("end-visit"));
  await page.getByTestId("end-visit-message").waitFor();
  await wait(HOLD_MS);
}

export async function receptionCollects(page, take, patientName) {
  await dwell(take, "reception-payments");
  const row = page.getByTestId("payments-charges").locator("tr, li").filter({ hasText: patientName }).first();
  take.shot("reception-invoice");
  await click(page, row.locator('[data-testid^="open-"]').first());
  await settle(page);
  await wait(1500);
  take.shot("reception-collect");
  await click(page, page.getByTestId("record-payment"));
  await page.waitForTimeout(600);
  await dwell(take, "reception-receipt");
  await wait(1400);
}

export async function ownerLooks(page, take, { home }) {
  await dwell(take, "owner-home");
  if (home !== "/reports") await go(page, "/reports");
  const tab = page.getByTestId("accounting-tab-dashboard");
  if (await tab.isVisible().catch(() => false)) await click(page, tab);
  await page.getByTestId("pnl-figures").waitFor();
  const today = new Date();
  const first = new Date(Date.UTC(today.getFullYear(), today.getMonth() - 1, 1)).toISOString().slice(0, 10);
  const last = new Date(Date.UTC(today.getFullYear(), today.getMonth(), 0)).toISOString().slice(0, 10);
  for (const [label, value] of [["From", first], ["To", last]]) {
    const input = page.getByLabel(label, { exact: true }).first();
    if (await input.isVisible().catch(() => false)) { await click(page, input); await input.fill(value); await wait(500); }
  }
  await settle(page);
  await dwell(take, "owner-pnl");
}

async function centre(locator) {
  const box = await locator.boundingBox();
  return [box.x + box.width / 2, box.y + box.height / 2];
}

export { go, settle, dwell };

// Screenshots of the screens stage 3a restyles, at 1366×768, into docs/design/stage-3a/, against seeded review data only.
// `node scripts/design/stage-3a-screenshots.mjs [baseUrl]`; it also prints each screen's horizontal overflow at 1366 and 1024 px.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const { chromium } = createRequire(path.join(ROOT, "apps", "web", "package.json"))("@playwright/test");
const BASE = process.argv[2] ?? "http://localhost:4173";
const OUT = path.join(ROOT, "docs", "design", "stage-3a");
// The seed's password is in the repository and is not a secret (blueprint.ts).
const SEED_PASSWORD = "dev-only-not-a-real-password";
const PHONES = { owner: "01005551001", reception: "01005551003", doctor: "01005551004" };

async function signIn(page, phone) {
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.locator('input[type="tel"]').first().fill(phone);
  await page.locator('input[type="password"]').first().fill(SEED_PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
}

async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

async function shoot(page, name, report) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
  const at1366 = await overflow(page);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.waitForTimeout(400);
  const at1024 = await overflow(page);
  await page.screenshot({ path: path.join(OUT, `${name}@1024.png`), fullPage: false });
  await page.setViewportSize({ width: 1366, height: 768 });
  report.push({ name, at1366, at1024 });
  console.log(`${name}.png  overflow 1366: ${at1366}px, 1024: ${at1024}px`);
}

async function visit(page, route, name, report, before) {
  await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" });
  if (before !== undefined) await before(page);
  await shoot(page, name, report);
}

async function as(browser, role, screens, report) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: "ar-EG" });
  const page = await context.newPage();
  await signIn(page, PHONES[role]);
  for (const [route, name, before] of screens) await visit(page, route, name, report, before);
  await context.close();
}

const clickFirst = (selector) => async (page) => {
  await page.locator(selector).first().click();
  await page.waitForLoadState("networkidle");
};
mkdirSync(OUT, { recursive: true });
const report = [];
const browser = await chromium.launch();
const signedOut = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: "ar-EG" });
const loginPage = await signedOut.newPage();
await visit(loginPage, "/", "01-sign-in", report);
await signedOut.close();

await as(browser, "reception", [
  ["/queue", "02-queue"],
  ["/patients", "03-patients"],
  ["/patients", "04-patient-file", clickFirst("tbody tr button")],
  ["/appointments", "05-appointments"],
  ["/day", "06-day-view"],
  ["/payments", "07-payments"],
  ["/payments", "08-collection-desk", clickFirst('[data-testid^="open-"]')],
], report);

await as(browser, "doctor", [
  ["/visits/patients", "12-doctor-patient-file", clickFirst('[data-testid^="my-patient-"]:not([data-testid^="my-patients"])')],
], report);

await as(browser, "owner", [
  ["/", "09-owner-home-timeline"],
  ["/schedules", "10-schedules"],
  ["/reports", "11-reports"],
  ["/reports", "11b-reports-payments", clickFirst('[data-testid="accounting-tab-payments"]')],
], report);

await browser.close();
const wide = report.filter((entry) => entry.at1366 > 0 || entry.at1024 > 0);
console.log(wide.length === 0 ? "no horizontal scroll at 1366 or 1024" : `HORIZONTAL SCROLL: ${JSON.stringify(wide)}`);
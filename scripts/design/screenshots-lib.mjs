// Shared by the stage screenshot scripts: sign in as a seeded role, shoot each screen full-page at 1366×768 and at 1024 px,
// and measure horizontal overflow at both widths. Seeded review data only; the seed's password is not a secret (blueprint.ts).
import { mkdirSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

export const ROOT = path.resolve(import.meta.dirname, "..", "..");
const { chromium } = createRequire(path.join(ROOT, "apps", "web", "package.json"))("@playwright/test");
const SEED_PASSWORD = "dev-only-not-a-real-password";
export const PHONES = {
  owner: "01005551001", admin: "01005551002", reception: "01005551003", doctor: "01005551004",
  // The second clinic's practising owner: only a practising owner or admin folds the admin group (foldsAdminGroup).
  practisingOwner: "01115552001",
};

async function signIn(page, base, phone) {
  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  await page.locator('input[type="tel"]').first().fill(phone);
  await page.locator('input[type="password"]').first().fill(SEED_PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function shoot(page, out, name, report) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
  const at1366 = await overflow(page);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.waitForTimeout(400);
  const at1024 = await overflow(page);
  await page.screenshot({ path: path.join(out, `${name}@1024.png`), fullPage: false });
  await page.setViewportSize({ width: 1366, height: 768 });
  report.push({ name, at1366, at1024 });
  console.log(`${name}.png  overflow 1366: ${at1366}px, 1024: ${at1024}px`);
}

export const clickFirst = (selector) => async (page) => {
  await page.locator(selector).filter({ visible: true }).first().click();
  await page.waitForLoadState("networkidle");
};
export const clickAll = (...selectors) => async (page) => {
  for (const selector of selectors) await clickFirst(selector)(page);
};

/** `groups` is [[role | null, [[route, name, before?], ...]], ...]; a null role is signed out. */
export async function run({ base, out, groups }) {
  mkdirSync(out, { recursive: true });
  const report = [];
  const browser = await chromium.launch();
  for (const [role, screens] of groups) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: "ar-EG" });
    const page = await context.newPage();
    if (role !== null) await signIn(page, base, PHONES[role]);
    for (const [route, name, before] of screens) {
      try {
        await page.goto(`${base}${route}`, { waitUntil: "networkidle" });
        if (before !== undefined) await before(page);
        await shoot(page, out, name, report);
      } catch (error) {
        console.log(`${name}: FAILED ${error.message.split("\n")[0]}`);
        report.push({ name, failed: true });
      }
    }
    await context.close();
  }
  await browser.close();
  const bad = report.filter((entry) => entry.failed || entry.at1366 > 0 || entry.at1024 > 0);
  console.log(bad.length === 0 ? "no horizontal scroll at 1366 or 1024" : `PROBLEMS: ${JSON.stringify(bad)}`);
}

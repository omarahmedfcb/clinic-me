// Silent marketing takes of the seeded review build (`npm run preview -- --reseed`): node scripts/demo/record.mjs [--only a,b] [--base URL] [--out DIR].
// Writes webm (and mp4 when a system ffmpeg exists) plus each take's shot timecodes; refuses any output inside the repository.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { INSTRUMENTS, NOTES as SPECIALTY_NOTES } from "./instruments.mjs";
import { outputDir } from "./output-dir.mjs";
import { doctorEndsWithFollowUp, doctorNotes, doctorOpensFromQueue, doctorOpensNext, doctorPrescribes, ownerLooks, PHONES, receptionCheckIn, receptionCollects,
  signedInState } from "./scenarios.mjs";
import { newRoleContext, Take, wait } from "./stage.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const { chromium } = createRequire(path.join(ROOT, "apps", "web", "package.json"))("@playwright/test");

const NOTES = { complaint: "Sore throat, 3 days", examination: "Temp 38.2", diagnosis: "Pharyngitis" };
const RX = { search: "Panadol", perDay: 3, days: 5 };
const nile = { reception: PHONES.nileReception, owner: PHONES.nileOwner, ownerHome: "/" };
const SCENARIOS = [
  { name: "tour", doctor: PHONES.hisham, doctorName: "هشام", ...nile, instrument: null, patient: ["منى عادل فهمي", "1991", "FEMALE"] },
  { name: "family-medicine", doctor: PHONES.hisham, doctorName: "هشام", ...nile, instrument: "FAMILY_MEDICINE", patient: ["عمرو سعيد البنا", "1984", "MALE"] },
  { name: "paediatrics", doctor: PHONES.dina, doctorName: "دينا", ...nile, instrument: "PAEDIATRICS", patient: ["يوسف أحمد رضوان", "2024", "MALE"] },
  { name: "obgyn", doctor: PHONES.obgyn, doctorName: "ريهام", ...nile, instrument: "OBGYN", patient: ["نهى محمد سالم", "1995", "FEMALE"] },
  { name: "ophthalmology", doctor: PHONES.ophthalmology, doctorName: "كريم سامي", ...nile, instrument: "OPHTHALMOLOGY", patient: ["طارق حسن عيسى", "1979", "MALE"] },
  { name: "dentistry", doctor: PHONES.dentist, doctorName: "سارة", ...nile, instrument: "DENTISTRY", patient: ["ريم خالد منصور", "1998", "FEMALE"] },
  { name: "nutrition", doctor: PHONES.nutrition, doctorName: "هالة", ...nile, instrument: "NUTRITION", patient: ["هبة سمير جاد", "1987", "FEMALE"] },
  { name: "ent", doctor: PHONES.ent, doctorName: "أيمن", ...nile, instrument: "ENT", patient: ["كريم وليد شاكر", "1990", "MALE"] },
  { name: "dermatology", doctor: PHONES.shifaOwner, doctorName: "مصطفى", reception: PHONES.shifaReception, owner: PHONES.shifaOwner,
    ownerHome: "/reports", instrument: "DERMATOLOGY", patient: ["سلمى ياسر عزت", "1993", "FEMALE"] },
];

function option(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : process.argv[at + 1];
}

function systemFfmpeg() {
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; }
}

async function segment(browser, take, holder, base, rawDir, start, act) {
  const context = await newRoleContext(browser, { state: holder.state, rawDir: process.argv.includes("--no-segments") ? undefined : rawDir });
  const page = await context.newPage();
  await page.goto(`${base}${start}`, { waitUntil: "networkidle" });
  await wait(600);
  await take.cut(page);
  try {
    return await act(page);
  } catch (error) {
    await page.screenshot({ path: path.join(rawDir, `failed-at-${start.replaceAll("/", "_")}.png`) }).catch(() => {});
    throw error;
  } finally {
    await take.release();
    holder.state = await context.storageState();
    await context.close();
  }
}

async function record(browser, base, out, scenario) {
  const rawDir = path.join(out, "raw", scenario.name);
  const [name, year, sex] = scenario.patient;
  const phone = `012${String(Date.now()).slice(-8)}`;
  const reception = { state: await signedInState(browser, newRoleContext, base, scenario.reception, false) };
  const doctor = { state: await signedInState(browser, newRoleContext, base, scenario.doctor, true) };
  const owner = scenario.owner === scenario.doctor ? doctor : { state: await signedInState(browser, newRoleContext, base, scenario.owner, true) };
  const take = new Take(path.join(out, `${scenario.name}.webm`));
  try {
    return await scenarioTake(browser, base, rawDir, scenario, take, { reception, doctor, owner, name, phone, year, sex });
  } finally {
    await take.finish();
  }
}

async function scenarioTake(browser, base, rawDir, scenario, take, { reception, doctor, owner, name, phone, year, sex }) {
  const checkIn = await segment(browser, take, reception, base, rawDir, "/queue",
    (page) => receptionCheckIn(page, take, { doctorName: scenario.doctorName, patient: { name, phone, year, sex }, walkIn: scenario.instrument === null }));
  const seen = await segment(browser, take, doctor, base, rawDir, "/", async (page) => {
    const patient = checkIn.walkIn ? await doctorOpensFromQueue(page, take, name) : await doctorOpensNext(page, take);
    await doctorNotes(page, take, scenario.instrument === null ? NOTES : SPECIALTY_NOTES[scenario.instrument]);
    if (scenario.instrument !== null) await INSTRUMENTS[scenario.instrument](page, take);
    await doctorPrescribes(page, take, RX);
    await doctorEndsWithFollowUp(page, take, 14);
    return patient;
  });
  await segment(browser, take, reception, base, rawDir, "/payments", (page) => receptionCollects(page, take, seen));
  await segment(browser, take, owner, base, rawDir, scenario.ownerHome, (page) => ownerLooks(page, take, { home: scenario.ownerHome }));
  return { ...(await take.finish()), walkIn: checkIn.walkIn, walkInName: name, seen };
}

const today = new Date().toISOString().slice(0, 10);
const out = outputDir(ROOT, option("out", undefined), today);
const base = option("base", "http://localhost:4173");
const only = option("only", undefined)?.split(",");
mkdirSync(out, { recursive: true });
const mp4 = systemFfmpeg();
const browser = await chromium.launch();
const results = [];
for (const scenario of SCENARIOS.filter((s) => only === undefined || only.includes(s.name))) {
  console.log(`recording ${scenario.name}`);
  try {
    const result = await record(browser, base, out, scenario);
    if (mp4) execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", result.file, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-r", "25",
      "-vf", "scale=1920:1080", "-movflags", "+faststart", result.file.replace(/\.webm$/, ".mp4")]);
    results.push({ name: scenario.name, ...result, bytes: statSync(result.file).size });
    console.log(`  ${scenario.name}: ${result.seconds.toFixed(1)} s, ${(statSync(result.file).size / 1e6).toFixed(1)} MB`);
  } catch (error) {
    console.log(`  ${scenario.name} FAILED: ${error.message.split("\n")[0]}`);
    results.push({ name: scenario.name, failed: error.message.split("\n")[0] });
  }
}
await browser.close();
const shotsFile = path.join(out, "shots.json");
const earlier = existsSync(shotsFile) ? JSON.parse(readFileSync(shotsFile, "utf8")).results : [];
const merged = [...earlier.filter((old) => !results.some((now) => now.name === old.name)), ...results];
writeFileSync(shotsFile, `${JSON.stringify({ mp4, results: merged }, null, 2)}\n`);
console.log(mp4 ? "mp4 written beside each webm" : "no system ffmpeg: webm only, no mp4");

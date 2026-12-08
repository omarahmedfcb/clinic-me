// The camera for scripts/demo/record.mjs: a drawn cursor, human-paced typing, and one continuous take per scenario built from
// the acting page's screencast, fed at a constant 25 fps into the ffmpeg Playwright already installed for its own videos.
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const FPS = 25;
export const VIEWPORT = { width: 1920, height: 1080 };

const CURSOR_SCRIPT = `(() => {
  if (window.__demoCursor) return; window.__demoCursor = true;
  window.print = () => {
    const root = document.getElementById("print-root");
    if (!root) return;
    const shade = document.createElement("div");
    shade.style.cssText = "position:fixed;inset:0;z-index:2147483646;background:rgba(15,23,42,.45);display:flex;justify-content:center;align-items:flex-start;overflow:hidden;padding:40px 0";
    const sheet = document.createElement("div");
    sheet.style.cssText = "width:210mm;background:#fff;box-shadow:0 24px 64px rgba(0,0,0,.35);border-radius:6px";
    sheet.innerHTML = root.innerHTML;
    shade.appendChild(sheet);
    document.body.appendChild(shade);
    setTimeout(() => shade.remove(), 4200);
  };
  const draw = () => {
    const dot = document.createElement("div");
    dot.id = "demo-cursor";
    dot.style.cssText = "position:fixed;left:-3px;top:-3px;width:22px;height:22px;pointer-events:none;z-index:2147483647;will-change:transform";
    dot.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2 L3 18 L7.5 13.8 L10.6 20.4 L13.4 19.2 L10.3 12.7 L16.5 12.7 Z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(dot);
    let x = 0, y = 0, s = 1;
    const place = () => { dot.style.transform = "translate(" + x + "px," + y + "px) scale(" + s + ")"; };
    addEventListener("mousemove", (e) => { x = e.clientX; y = e.clientY; place(); }, true);
    addEventListener("mousedown", () => { s = 0.82; place(); }, true);
    addEventListener("mouseup", () => { s = 1; place(); }, true);
  };
  if (document.documentElement) draw(); else addEventListener("DOMContentLoaded", draw);
})();`;

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function newRoleContext(browser, { state, rawDir }) {
  const context = await browser.newContext({
    viewport: VIEWPORT, deviceScaleFactor: 1, locale: "ar-EG", storageState: state,
    ...(rawDir === undefined ? {} : { recordVideo: { dir: rawDir, size: VIEWPORT } }),
  });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(CURSOR_SCRIPT);
  return context;
}

export async function click(page, locator, { hold = 200 } = {}) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box === null) throw new Error("click: element has no box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await wait(hold);
  await locator.click();
}

export async function type(page, locator, text) {
  await click(page, locator, { hold: 100 });
  await page.keyboard.press("Control+A");
  for (const char of text) {
    await page.keyboard.type(char);
    await wait(60 + Math.floor(Math.random() * 31));
  }
}

export async function choose(page, locator, value) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await wait(250);
  await locator.selectOption(value);
  await wait(350);
}

export function playwrightFfmpeg() {
  const roots = [process.env["PLAYWRIGHT_BROWSERS_PATH"], path.join(process.env["LOCALAPPDATA"] ?? "", "ms-playwright"),
    path.join(os.homedir(), ".cache", "ms-playwright"), path.join(os.homedir(), "Library", "Caches", "ms-playwright")];
  for (const root of roots) {
    if (!root || !existsSync(root)) continue;
    for (const dir of readdirSync(root).filter((name) => name.startsWith("ffmpeg-")).sort().reverse()) {
      const exe = readdirSync(path.join(root, dir)).find((name) => name.startsWith("ffmpeg"));
      if (exe !== undefined) return path.join(root, dir, exe);
    }
  }
  throw new Error("Playwright's ffmpeg was not found; run `npx playwright install ffmpeg` in apps/web.");
}

export class Take {
  constructor(file) {
    this.file = file;
    this.frame = null;
    this.frames = 0;
    this.shots = [];
    this.ffmpeg = spawn(playwrightFfmpeg(), ["-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "pipe:0",
      "-an", "-c:v", "libvpx", "-b:v", "6M", "-crf", "8", "-qmin", "0", "-qmax", "40", "-deadline", "realtime", "-cpu-used", "4", "-y", file],
      { stdio: ["pipe", "ignore", "inherit"] });
    this.closed = new Promise((resolve) => this.ffmpeg.on("close", resolve));
  }

  async cut(page) {
    await this.release();
    this.session = await page.context().newCDPSession(page);
    this.session.on("Page.screencastFrame", ({ data, sessionId }) => {
      this.frame = Buffer.from(data, "base64");
      void this.session?.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    });
    this.frame = null;
    await this.session.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: VIEWPORT.width, maxHeight: VIEWPORT.height, everyNthFrame: 1 });
    this.started = this.started === undefined ? Date.now() : this.started + (Date.now() - this.pausedAt);
    this.timer = setInterval(() => this.tick(), 1000 / FPS);
  }

  tick() {
    if (this.frame === null) return;
    const due = Math.floor(((Date.now() - this.started) * FPS) / 1000);
    while (this.frames <= due) { this.ffmpeg.stdin.write(this.frame); this.frames += 1; }
  }

  shot(id) {
    this.shots.push({ id, at: this.frames / FPS });
  }

  async release() {
    if (this.session === undefined) return;
    clearInterval(this.timer);
    this.pausedAt = Date.now();
    await this.session.send("Page.stopScreencast").catch(() => {});
    await this.session.detach().catch(() => {});
    this.session = undefined;
  }

  finish() {
    this.done ??= (async () => {
      await this.release();
      clearInterval(this.timer);
      this.ffmpeg.stdin.end();
      await this.closed;
      return { file: this.file, seconds: this.frames / FPS, shots: this.shots };
    })();
    return this.done;
  }
}

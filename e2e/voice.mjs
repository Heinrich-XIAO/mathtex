// Real voice round trip through the deployed UI: Chromium's fake microphone
// plays a WAV file while the script holds space, then reports what rendered.
// usage: node e2e/voice.mjs <wav> [url] [--lines-before N] [--shot out.png]
import { chromium } from "playwright";
import { statSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const wav = resolve(args[0]);
const url = args[1] && !args[1].startsWith("--") ? args[1] : "https://mathtex.vercel.app/";
const shot = args.includes("--shot") ? args[args.indexOf("--shot") + 1] : null;
const storage = args.includes("--state") ? args[args.indexOf("--state") + 1] : null;
const clipMs = ((statSync(wav).size - 44) / 32000) * 1000;

const browser = await chromium.launch({
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}%noloop`, "--autoplay-policy=no-user-gesture-required"],
});
const context = await browser.newContext({ permissions: ["microphone", "clipboard-read", "clipboard-write"], ...(storage ? { storageState: storage } : {}) });
const page = await context.newPage();
page.on("console", (m) => m.text().startsWith("[mathtex]") && console.error(m.text().slice(0, 300)));
await page.goto(url, { waitUntil: "networkidle" });
await page.evaluate(() => document.querySelector("dialog[open]")?.close());
const before = await page.locator("li.line:not(.pending)").count();
await page.mouse.click(5, 300);
await page.keyboard.down("Space");
await page.waitForTimeout(clipMs + 250);
await page.keyboard.up("Space");
const released = Date.now();
const outcome = await Promise.race([
  page.waitForFunction((n) => (window.__mathtexTimings?.length ?? 0) > 0 || document.querySelector(".banner"), before, { timeout: 30000 }).then(() => "done"),
]).catch(() => "timeout");
const wall = Date.now() - released;
await page.waitForTimeout(400);
const lines = await page.$$eval("li.line:not(.pending)", (els) => els.map((e) => ({
  latex: e.querySelector("annotation")?.textContent?.replace(/^\\displaystyle\s*/, "") ?? "",
  transcript: e.querySelector(".transcript")?.textContent ?? "",
  uncertain: e.classList.contains("uncertain"),
})));
const banner = await page.locator(".banner").textContent().catch(() => null);
const timings = await page.evaluate(() => window.__mathtexTimings ?? []);
if (shot) await page.screenshot({ path: shot });
if (storage) await context.storageState({ path: storage });
console.log(JSON.stringify({ outcome, before, lines, banner, timings, wallMs: wall }, null, 1));
await browser.close();

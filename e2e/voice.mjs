// Real voice round trip through the deployed UI: Chromium's fake microphone
// plays a WAV file while the script holds space, then reports what rendered.
// usage: node e2e/voice.mjs <wav> [url] [--say "<words>" | --no-say] [--hold ms] [--shot out.png]
import { chromium } from "playwright";
import { statSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const wav = resolve(args[0]);
const url = args[1] && !args[1].startsWith("--") ? args[1] : "https://mathtex.vercel.app/";
// Make the fake mic start the clip when the take starts: keep the page from warming the mic early.
const shot = args.includes("--shot") ? args[args.indexOf("--shot") + 1] : null;
const storage = args.includes("--state") ? args[args.indexOf("--state") + 1] : null;
// --hold: how long the key stays down after the clip ends.
const holdMs = args.includes("--hold") ? Number(args[args.indexOf("--hold") + 1]) : 250;
const clipMs = ((statSync(wav).size - 44) / 32000) * 1000;

// --chrome: real Google Chrome (its speech recognizer works; Chromium's doesn't), in a visible window.
const realChrome = args.includes("--chrome");
const browser = await chromium.launch({
  ...(realChrome ? { channel: "chrome", headless: false } : {}),
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}%noloop`, "--autoplay-policy=no-user-gesture-required"],
});
const context = await browser.newContext({ permissions: ["microphone", "clipboard-read", "clipboard-write"], ...(storage ? { storageState: storage } : {}) });
// --say "<words>": a stand-in recognizer (Chrome's refuses automated sessions)
// that streams the words while the key is held and finalises them 300 ms after release.
// --no-say: the stand-in hears nothing, so any words must come from the cloud transcriber.
const sayText = args.includes("--no-say") ? "" : args.includes("--say") ? args[args.indexOf("--say") + 1] : null;
if (sayText !== null) {
  await context.addInitScript((words) => {
    class FakeRecognition {
      constructor() { this.continuous = false; this.interimResults = false; this.lang = ""; }
      start() {
        const parts = words ? words.split(" ") : [];
        let i = 0;
        this.timer = setInterval(() => {
          if (i < parts.length) i++;
          this.onresult?.({ results: [Object.assign([{ transcript: parts.slice(0, i).join(" ") }], { isFinal: false })] });
        }, 180);
      }
      stop() {
        clearInterval(this.timer);
        setTimeout(() => {
          this.onresult?.({ results: [Object.assign([{ transcript: words }], { isFinal: true })] });
          this.onend?.();
        }, 300);
      }
      abort() { clearInterval(this.timer); this.onend?.(); }
    }
    window.SpeechRecognition = FakeRecognition;
    window.webkitSpeechRecognition = FakeRecognition;
  }, sayText);
}
const page = await context.newPage();
page.on("console", (m) => m.text().startsWith("[mathtex]") && console.error(m.text().slice(0, 300)));
await page.goto(url, { waitUntil: "networkidle" });
await page.evaluate(() => document.querySelector("dialog[open]")?.close());
const before = await page.locator("li.line:not(.pending)").count();
await page.mouse.click(5, 300);
await page.keyboard.down("Space");
await page.waitForTimeout(clipMs + holdMs);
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
console.log(JSON.stringify({ outcome, before, lines, banner, heard: timings.at(-1)?.heard ?? null, sttMs: timings.at(-1)?.sttMs ?? null, timings, wallMs: wall }, null, 1));
await browser.close();

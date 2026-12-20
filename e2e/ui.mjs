// UI checks that need no model: documents, dialogs, undo/redo across reload,
// long-equation fitting, scrolling. usage: node e2e/ui.mjs [url] [--shots dir]
import { chromium } from "playwright";

const url = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "http://localhost:3000/";
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? "✓" : "✗"} ${msg}`); if (!ok) fails.push(msg); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 }, permissions: ["clipboard-read", "clipboard-write"] });
const page = await ctx.newPage();
page.on("pageerror", (e) => fails.push(`page error: ${e.message}`));
await page.goto(url, { waitUntil: "networkidle" });

check(await page.locator("dialog[open]").isVisible(), "context dialog offered on first load");
await page.getByRole("button", { name: "Skip" }).click();
await page.reload({ waitUntil: "networkidle" });
check(!(await page.locator("dialog[open]").count()), "context dialog not shown again");

const name = await page.evaluate(() => JSON.parse(localStorage.getItem("mathtex:v2:state")).docs[0].name);
check(/^\d\d\/\d\d\/\d\d \d\d:\d\d$/.test(name), `default name is dd/mm/yy hh:mm (${name})`);

// Seed lines, including long ones, through the real store format.
const long = "x = \\frac{-b \\pm \\sqrt{b^{2} - 4ac + \\alpha\\beta\\gamma\\delta + \\int_{0}^{1} e^{-t^{2}}\\,dt}}{2a} + \\sum_{n=1}^{\\infty} \\frac{(-1)^{n}}{n^{2}} = y + z + w + \\frac{a}{b} + \\frac{c}{d} + \\frac{e}{f} + \\frac{g}{h} + \\frac{p}{q}";
await page.evaluate((long) => {
  const s = JSON.parse(localStorage.getItem("mathtex:v2:state"));
  const mk = (latex, i) => ({ id: `l${i}`, latex, transcript: `line ${i}`, uncertain: i === 2, note: i === 2 ? "unclear" : "", createdAt: i });
  s.docs[0].lines = [mk("\\frac{dy}{dx} = x^{2}(x^{3})", 0), mk(long, 1), mk("a^{2}+b^{2}=c^{2}", 2), ...Array.from({ length: 40 }, (_, i) => mk(`y_{${i}} = ${i}x + ${i}`, i + 3))];
  localStorage.setItem("mathtex:v2:state", JSON.stringify(s));
}, long);
await page.reload({ waitUntil: "networkidle" });
check((await page.locator("li.line").count()) === 43, "43 lines render");
check(await page.locator("li.line.uncertain").count() === 1, "uncertain line is marked");

// Long line fits: no horizontal overflow, and "x =" is not alone on a row.
const fit = await page.locator("li.line").nth(1).evaluate((li) => {
  const m = li.querySelector(".math");
  const chunks = [...li.querySelectorAll(".math-chunk")];
  return { overflow: m.scrollWidth - m.clientWidth, chunks: chunks.length, first: chunks[0]?.textContent?.slice(0, 40), firstW: chunks[0]?.getBoundingClientRect().width };
});
check(fit.overflow <= 1, `long line fits its column (overflow ${fit.overflow}px)`);
check(fit.chunks === 0 || fit.firstW > 120, `left-hand side is not stranded (chunks ${fit.chunks}, first chunk ${Math.round(fit.firstW ?? 0)}px)`);

// Mobile width too.
await page.setViewportSize({ width: 380, height: 760 });
await page.waitForTimeout(200);
const mobileOverflow = await page.locator("li.line .math").evaluateAll((ms) => Math.max(...ms.map((m) => m.scrollWidth - m.clientWidth)));
check(mobileOverflow <= 1, `all lines fit at 380px (max overflow ${mobileOverflow}px)`);
await page.evaluate(() => window.scrollTo(0, 0));
if (shots) await page.screenshot({ path: `${shots}/mobile.png` });
await page.setViewportSize({ width: 1100, height: 800 });

// Scrolls with many lines.
const scroll = await page.evaluate(() => { window.scrollTo(0, 0); const h = document.documentElement.scrollHeight; window.scrollTo(0, h); return { h, y: window.scrollY }; });
check(scroll.h > 2000 && scroll.y > 1000, `page scrolls (${scroll.h}px tall)`);

// Delete a line, undo, redo, and undo survives reload.
await page.locator("li.line").first().hover();
await page.locator("li.line").first().getByRole("button", { name: "Delete line" }).click();
check((await page.locator("li.line").count()) === 42, "delete line");
await page.keyboard.press("Control+z");
check((await page.locator("li.line").count()) === 43, "Ctrl+Z undoes");
await page.keyboard.press("Control+y");
check((await page.locator("li.line").count()) === 42, "Ctrl+Y redoes");
await page.reload({ waitUntil: "networkidle" });
await page.getByRole("button", { name: "Undo" }).click();
check((await page.locator("li.line").count()) === 43, "undo button works after reload");

// Copy all.
await page.getByRole("button", { name: "Copy all LaTeX" }).click();
const clip = await page.evaluate(() => navigator.clipboard.readText());
check(clip.startsWith("\\[ \\frac{dy}{dx}"), "copy all puts LaTeX on the clipboard");

// Documents: new, rename, delete with a confirmation dialog.
await page.getByRole("button", { name: "Documents" }).click();
await page.getByRole("button", { name: "New document" }).click();
check((await page.locator("li.line").count()) === 0, "new document is empty");
await page.getByRole("button", { name: "Documents" }).click();
const docs = page.locator(".drawer-list li");
check((await docs.count()) === 2, "two documents listed");
await docs.first().getByRole("button", { name: /Rename/ }).click();
await page.locator("dialog[open] input").fill("Homework 3");
await page.locator("dialog[open]").getByRole("button", { name: "Save" }).click();
check((await page.locator(".drawer-name").first().textContent()) === "Homework 3", "rename");
await docs.first().getByRole("button", { name: /Delete/ }).click();
check(await page.locator("dialog[open]").getByText("Delete document?").isVisible(), "delete asks in a dialog");
if (shots) await page.screenshot({ path: `${shots}/delete-dialog.png` });
await page.locator("dialog[open]").getByRole("button", { name: "Cancel" }).click();
check((await docs.count()) === 2, "cancel keeps the document");
await docs.first().getByRole("button", { name: /Delete/ }).click();
await page.locator("dialog[open]").getByRole("button", { name: "Delete" }).click();
check((await docs.count()) === 1, "confirm deletes it");
await page.keyboard.press("Escape");
await page.mouse.click(900, 400);

// Manifest and icons for install.
const man = await page.evaluate(async () => (await fetch("/manifest.webmanifest")).json());
check(man.display === "standalone" && man.icons.length >= 2, "web manifest");
const icon = await page.evaluate(async () => (await fetch("/icons/512")).headers.get("content-type"));
check(icon === "image/png", "512 icon");

if (shots) await page.screenshot({ path: `${shots}/desktop.png`, fullPage: false });
await browser.close();
console.log(fails.length ? `\n${fails.length} failed:\n${fails.join("\n")}` : "\nall passed");
process.exit(fails.length ? 1 : 0);

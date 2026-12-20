// Two browsers, one workspace: edits, new documents and deletes on one show up
// on the other. usage: node e2e/sync.mjs [url]
import { chromium } from "playwright";

const url = process.argv[2] ?? "http://localhost:3123/";
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? "✓" : "✗"} ${msg}`); if (!ok) fails.push(msg); };
const browser = await chromium.launch();
const open = async () => {
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  await ctx.addInitScript(() => localStorage.setItem("mathtex:v2:seen-context", "1"));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => fails.push(`page error: ${e.message}`));
  return page;
};
const drawerNames = (p) => p.$$eval(".drawer-name", (els) => els.map((e) => e.textContent));
const inDrawer = async (p, fn) => { await p.getByRole("button", { name: "Documents" }).click(); await p.waitForTimeout(250); const r = await fn(); await p.keyboard.press("Escape"); await p.locator(".drawer-scrim").click({ force: true }).catch(() => {}); return r; };

// Device A: seed a document with lines and wait for it to sync.
const a = await open();
await a.goto(url, { waitUntil: "networkidle" });
const tag = `Sync test ${Date.now() % 100000}`;
await a.evaluate((tag) => {
  const s = JSON.parse(localStorage.getItem("mathtex:v2:state"));
  const now = Date.now();
  s.docs[0] = { ...s.docs[0], name: tag, updatedAt: now, lines: [{ id: "l1", latex: "e^{i\\pi}+1=0", transcript: "e to the i pi plus one equals zero", uncertain: false, note: "", createdAt: now }] };
  localStorage.setItem("mathtex:v2:state", JSON.stringify(s));
}, tag);
await a.reload({ waitUntil: "networkidle" });
await a.waitForTimeout(1500);
const status = await inDrawer(a, () => a.locator(".sync").textContent());
check(status.includes("Synced"), `device A reports synced (${status.trim().slice(0, 40)})`);
await a.getByRole("button", { name: "Documents" }).click();
await a.getByRole("button", { name: "Copy link for another device" }).click();
const link = await a.evaluate(() => navigator.clipboard.readText());
await a.keyboard.press("Escape");
await a.locator(".drawer-scrim").click({ force: true });
check(/\?w=[0-9a-f-]{32,}/.test(link), "device link copied");

// Device B opens the link: same document, same line; its blank default doc is gone.
const b = await open();
await b.goto(link.replace(/^https?:\/\/[^/]+\//, url), { waitUntil: "networkidle" });
await b.waitForTimeout(2000);
check(!(await b.evaluate(() => location.search)), "link parameter removed from the address bar");
const bNames = await inDrawer(b, () => drawerNames(b));
check(bNames.length === 1 && bNames[0] === tag, `device B sees exactly A's document (${JSON.stringify(bNames)})`);
check((await b.locator("li.line annotation").first().textContent())?.includes("e^{i\\pi}+1=0"), "device B renders A's line");

// B edits (delete the line), A sees it live without reload.
await b.locator("li.line").first().hover();
await b.locator("li.line").first().getByRole("button", { name: "Delete line" }).click();
await a.waitForTimeout(2000);
check((await a.locator("li.line").count()) === 0, "A sees B's edit live");

// A makes a new document; B gets it live. Then B deletes it with the dialog; A loses it.
await a.getByRole("button", { name: "Documents" }).click();
await a.getByRole("button", { name: "New document" }).click();
await a.getByRole("button", { name: "Documents" }).click();
await a.locator(".drawer-list li").first().getByRole("button", { name: /Rename/ }).click();
await a.locator("dialog[open] input").fill("Second doc");
await a.locator("dialog[open]").getByRole("button", { name: "Save" }).click();
await a.keyboard.press("Escape");
await b.waitForTimeout(2000);
const bNames2 = await inDrawer(b, () => drawerNames(b));
check(bNames2.includes("Second doc"), `B sees A's new document live (${JSON.stringify(bNames2)})`);
await b.getByRole("button", { name: "Documents" }).click();
await b.locator(".drawer-list li", { hasText: "Second doc" }).getByRole("button", { name: /Delete/ }).click();
await b.locator("dialog[open]").getByRole("button", { name: "Delete" }).click();
await a.waitForTimeout(2000);
const aNames = await a.$$eval(".drawer-name", (els) => els.map((e) => e.textContent));
check(!aNames.includes("Second doc"), `A loses the document B deleted (${JSON.stringify(aNames)})`);

// A reload keeps everything (server and local agree).
await a.reload({ waitUntil: "networkidle" });
await a.waitForTimeout(1500);
const aNames2 = await inDrawer(a, () => drawerNames(a));
check(aNames2.length === 1 && aNames2[0] === tag, `after reload A has just the synced document (${JSON.stringify(aNames2)})`);

await browser.close();
console.log(fails.length ? `\n${fails.length} failed:\n${fails.join("\n")}` : "\nall passed");
process.exit(fails.length ? 1 : 0);

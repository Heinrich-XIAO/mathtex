// Benchmark models on the spoken-math clips through the deployed /api/dictate.
// usage: node bench/run.mjs model1 model2 ... [--voices Samantha,Daniel] [--cases demo,poly] [--conc 4]
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const valued = new Set(["--voices", "--cases", "--conc", "--url"]);
const models = argv.filter((a, i) => !a.startsWith("--") && !valued.has(argv[i - 1]));
const voices = opt("--voices", "")?.split(",").filter(Boolean);
const only = opt("--cases", "")?.split(",").filter(Boolean);
const conc = Number(opt("--conc", "4"));
// --text: send what a speech recognizer would produce instead of audio (Claude path).
const textMode = argv.includes("--text");
const url = opt("--url", "https://mathtex.vercel.app/api/dictate");
const token = readFileSync(`${homedir()}/.config/mathtex/bench_token`, "utf8").trim();
const cases = JSON.parse(readFileSync(new URL("./cases.json", import.meta.url)));
const clipDir = new URL("./clips/", import.meta.url);

export function norm(s) {
  return s
    .replace(/\\(left|right|big|Big|bigg|Bigg)\b\s*/g, "")
    .replace(/\\[,;:! ]/g, "")
    .replace(/\\[dt]frac/g, "\\frac")
    .replace(/\\(Longrightarrow|Rightarrow|implies)\b/g, "\\implies")
    .replace(/\\le\b/g, "\\leq").replace(/\\ge\b/g, "\\geq").replace(/\\ne\b/g, "\\neq")
    .replace(/\\mathrm\{d\}/g, "d").replace(/\\operatorname\{(\w+)\}/g, "\\$1")
    .replace(/\\cdot\s*/g, "\\cdot")
    .replace(/\s+/g, "")
    .replace(/([_^])\{([^{}\\])\}/g, "$1$2")
    .replace(/([_^])\{(\\[a-zA-Z]+)\}/g, "$1$2")
    .replace(/\\(dot|bar|hat|vec)\{(\w)\}/g, "\\$1$2")
    .replace(/[.,]$/, "");
}

function finalLines(start, result) {
  let lines = start.map((latex, i) => ({ id: i, latex }));
  const ids = lines.map((l) => l.id);
  const del = new Set(), rep = new Map(), add = [];
  for (const op of result.ops) {
    if (op.op === "add") add.push({ id: `n${add.length}`, latex: op.latex });
    else if (op.op === "delete") del.add(ids[op.line - 1]);
    else rep.set(ids[op.line - 1], op.latex);
  }
  lines = lines.filter((l) => !del.has(l.id)).map((l) => (rep.has(l.id) ? { ...l, latex: rep.get(l.id) } : l));
  return [...lines, ...add].map((l) => l.latex);
}

/** A recognizer-style transcript of a case: lowercase words, no pause markup or punctuation. */
const recognized = (c) => c.text ?? c.say.replace(/\[\[[^\]]*\]\]/g, " ").replace(/[.,]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

async function one(model, c, file) {
  const input = file ? { audio: readFileSync(new URL(file, clipDir)).toString("base64") } : { transcript: recognized(c) };
  const t0 = performance.now();
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-bench-token": token, "x-model": model },
    body: JSON.stringify({ ...input, lines: c.lines ?? [], target: c.target ?? 0, context: "" }),
  });
  const text = await res.text();
  const total = performance.now() - t0;
  const events = text.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return { t: "error", error: l.slice(0, 200) }; } });
  const done = events.find((e) => e.t === "done");
  const err = events.find((e) => e.t === "error");
  if (!done) return { model, case: c.id, file, ok: false, error: err?.error ?? `HTTP ${res.status}`, total };
  const r = done.result;
  let ok;
  let got;
  if (c.expect === "ignore") {
    ok = r.ignore || r.ops.length === 0;
    got = r.ignore ? "ignore" : finalLines([], r);
  } else {
    got = finalLines(c.lines ?? [], r);
    ok = c.expect.some((exp) => exp.length === got.length && exp.every((e, i) => norm(e) === norm(got[i])));
  }
  return { model, case: c.id, file: file ?? `text:${recognized(c)}`, ok, got, transcript: r.transcript, uncertain: r.ops.some((o) => o.uncertain), total: Math.round(total), modelMs: r.modelMs, firstTokenMs: done.firstTokenMs };
}

const files = readdirSync(clipDir).filter((f) => f.endsWith(".wav"));
const jobs = [];
for (const model of models)
  for (const c of cases) {
    if (only?.length && !only.includes(c.id)) continue;
    if (textMode) {
      if (c.say || c.text) jobs.push([model, c, null]);
      continue;
    }
    if (c.textOnly) continue;
    for (const f of files.filter((f) => f.startsWith(`${c.id}__`))) {
      const voice = f.split("__")[1].replace(".wav", "");
      if (voices?.length && voice !== "none" && !voices.includes(voice)) continue;
      jobs.push([model, c, f]);
    }
  }

const results = [];
let next = 0;
await Promise.all(Array.from({ length: conc }, async () => {
  while (next < jobs.length) {
    const [m, c, f] = jobs[next++];
    let r;
    try { r = await one(m, c, f); } catch (e) { r = { model: m, case: c.id, file: f, ok: false, error: String(e) }; }
    results.push(r);
    process.stderr.write(r.ok ? "." : "x");
  }
}));
process.stderr.write("\n");

const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]) : NaN; };
const summary = models.map((m) => {
  const rs = results.filter((r) => r.model === m);
  const okd = rs.filter((r) => r.modelMs);
  return {
    model: m,
    accuracy: `${rs.filter((r) => r.ok).length}/${rs.length}`,
    errors: rs.filter((r) => r.error).length,
    p50_model_ms: pct(okd.map((r) => r.modelMs), 0.5),
    p90_model_ms: pct(okd.map((r) => r.modelMs), 0.9),
    p50_total_ms: pct(okd.map((r) => r.total), 0.5),
    p50_first_token_ms: pct(okd.map((r) => r.firstTokenMs), 0.5),
  };
});
console.table(summary);
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
writeFileSync(new URL(`./results/${stamp}.raw.json`, import.meta.url), JSON.stringify(results, null, 1));
writeFileSync(new URL(`./results/${stamp}.summary.json`, import.meta.url), JSON.stringify(summary, null, 1));
for (const r of results.filter((r) => !r.ok).sort((a, b) => (a.model + a.case).localeCompare(b.model + b.case)))
  console.log(`✗ ${r.model} ${r.file}: ${r.error ?? JSON.stringify(r.got)}  [${r.transcript ?? ""}]`);

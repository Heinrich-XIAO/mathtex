import type { DictateResult, Op } from "./types";

/** Events /api/dictate streams to the browser as newline-delimited JSON. */
export type StreamEvent =
  | { t: "delta"; text: string }
  | { t: "done"; result: DictateResult; firstTokenMs: number }
  | { t: "error"; error: string };

/** Parse the model's JSON reply, tolerating code fences and missing or malformed fields. */
export function parseModelJson(text: string): Omit<DictateResult, "model" | "modelMs" | "heard" | "sttMs"> {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error(`Model did not return JSON: ${text.slice(0, 200)}`);
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error(`Model returned malformed JSON: ${text.slice(0, 200)}`);
  }
  const transcript = typeof raw.transcript === "string" ? raw.transcript.trim() : "";
  const ops: Op[] = [];
  for (const o of Array.isArray(raw.ops) ? raw.ops : []) {
    if (!o || typeof o !== "object") continue;
    const r = o as Record<string, unknown>;
    const latex = typeof r.latex === "string" ? cleanLatex(r.latex) : "";
    const line = typeof r.line === "number" ? Math.trunc(r.line) : 0;
    const uncertain = r.uncertain === true;
    const note = typeof r.note === "string" ? r.note : "";
    if (r.op === "add" && latex) ops.push({ op: "add", latex, uncertain, note });
    else if (r.op === "replace" && latex && line > 0) ops.push({ op: "replace", line, latex, uncertain, note });
    else if (r.op === "delete" && line > 0) ops.push({ op: "delete", line });
  }
  const ignore = raw.ignore === true || (ops.length === 0 && !transcript);
  return { transcript, ignore, ops: ignore ? [] : ops };
}

function cleanLatex(s: string): string {
  return s.trim().replace(/^\$\$?|\$\$?$/g, "").replace(/^\\\[|\\\]$/g, "").trim();
}

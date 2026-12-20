import "server-only";
import { RESPONSE_SCHEMA, SYSTEM_PROMPT, userPrompt } from "./prompt";
import type { DictateRequest, DictateResult, Op } from "./types";

/** Chosen by bench/README results; override with the MODEL env var. */
export const DEFAULT_MODEL = "google/gemini-3.5-flash-lite";

export class ModelError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

export async function transcribe(req: DictateRequest, model: string): Promise<DictateResult> {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key) throw new ModelError("OPENROUTER_API_KEY is not set", 500);
  const started = Date.now();
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://mathtex.vercel.app",
      "X-Title": "MathTex",
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 1500,
      reasoning: { effort: "none", exclude: true },
      provider: { sort: "latency" },
      response_format: { type: "json_schema", json_schema: { name: "dictation", strict: true, schema: RESPONSE_SCHEMA } },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            { type: "text", text: userPrompt(req.lines, req.target, req.context) },
            { type: "input_audio", input_audio: { data: req.audio, format: "wav" } },
          ],
        },
      ],
    }),
  });
  const modelMs = Date.now() - started;
  const body = await res.text();
  if (!res.ok) {
    // Shape only, never the key itself: helps tell a malformed key from a revoked one.
    const shape = res.status === 401 ? ` (key shape: sk-or-v1 prefix ${key.startsWith("sk-or-v1-")}, length ${key.length})` : "";
    throw new ModelError(`OpenRouter ${res.status}: ${body.slice(0, 400)}${shape}`);
  }
  let content: unknown;
  try {
    content = JSON.parse(body).choices?.[0]?.message?.content;
  } catch {
    throw new ModelError(`OpenRouter returned non-JSON: ${body.slice(0, 200)}`);
  }
  if (typeof content !== "string") throw new ModelError(`No content from model: ${body.slice(0, 300)}`);
  return { ...parseModelJson(content), model, modelMs };
}

/** Parse the model's JSON, tolerating code fences and missing fields. */
export function parseModelJson(text: string): Omit<DictateResult, "model" | "modelMs"> {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new ModelError(`Model did not return JSON: ${text.slice(0, 200)}`);
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new ModelError(`Model returned malformed JSON: ${text.slice(0, 200)}`);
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
  return s
    .trim()
    .replace(/^\$\$?|\$\$?$/g, "")
    .replace(/^\\\[|\\\]$/g, "")
    .trim();
}

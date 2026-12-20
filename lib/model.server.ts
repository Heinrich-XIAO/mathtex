import "server-only";
import { RESPONSE_SCHEMA, SYSTEM_PROMPT, userPrompt } from "./prompt";
import type { DictateRequest, DictateResult, Op } from "./types";

/** Chosen from bench results (see README); override with the MODEL env var. */
export const DEFAULT_MODEL = "google/gemini-3.5-flash-lite";

export class ModelError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

/** Events sent to the browser as newline-delimited JSON. */
export type StreamEvent =
  | { t: "delta"; text: string }
  | { t: "done"; result: DictateResult; firstTokenMs: number }
  | { t: "error"; error: string };

function requestBody(req: DictateRequest, model: string) {
  return {
    model,
    stream: true,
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
  };
}

/**
 * Stream the model's answer: raw text deltas as they arrive (so the UI can show
 * the transcript early), then one "done" event with the parsed result.
 */
export function transcribeStream(req: DictateRequest, model: string): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      const send = (e: StreamEvent) => controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      try {
        const key = process.env.OPENROUTER_API_KEY?.trim();
        if (!key) throw new ModelError("OPENROUTER_API_KEY is not set", 500);
        const started = Date.now();
        const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "HTTP-Referer": "https://mathtex.vercel.app", "X-Title": "MathTex" },
          body: JSON.stringify(requestBody(req, model)),
        });
        if (!res.ok || !res.body) throw new ModelError(`OpenRouter ${res.status}: ${(await res.text()).slice(0, 400)}`);
        let text = "";
        let firstTokenMs = 0;
        let buf = "";
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let nl: number;
          while ((nl = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (data === "[DONE]") continue;
            let chunk: { choices?: { delta?: { content?: string } }[]; error?: { message?: string } };
            try {
              chunk = JSON.parse(data);
            } catch {
              continue;
            }
            if (chunk.error) throw new ModelError(`Model error: ${chunk.error.message ?? "unknown"}`);
            const delta = chunk.choices?.[0]?.delta?.content;
            if (delta) {
              if (!firstTokenMs) firstTokenMs = Date.now() - started;
              text += delta;
              send({ t: "delta", text: delta });
            }
          }
        }
        send({ t: "done", result: { ...parseModelJson(text), model, modelMs: Date.now() - started }, firstTokenMs });
      } catch (e) {
        console.error("dictate failed", e);
        send({ t: "error", error: e instanceof Error ? e.message : "failed" });
      } finally {
        controller.close();
      }
    },
  });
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
  return s.trim().replace(/^\$\$?|\$\$?$/g, "").replace(/^\\\[|\\\]$/g, "").trim();
}

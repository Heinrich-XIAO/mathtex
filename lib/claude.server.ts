import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema";
import { parseModelJson, type StreamEvent } from "./parse";
import type { DictateResult } from "./types";
import { RESPONSE_SCHEMA, SYSTEM_PROMPT, userPrompt } from "./prompt";

/**
 * Chosen from bench results (see README); override with the CLAUDE_MODEL env var.
 * A ":fast" suffix asks for fast mode (higher output speed at a higher price).
 */
export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5:fast";

export type TextRequest = { transcript: string; lines: string[]; target: number; context: string };

/**
 * Per-model settings for the lowest latency each model allows: thinking off
 * where the model permits it, otherwise the lowest effort.
 */
function modelSettings(model: string) {
  if (model.startsWith("claude-haiku")) return { thinking: { type: "disabled" as const }, effort: "low" as const, fallback: false };
  if (model.startsWith("claude-sonnet-5-5")) return { thinking: { type: "between_tools" as const }, effort: "low" as const, fallback: true };
  // Opus 5.5 / Fable: thinking can't be turned off, so keep effort low.
  return { thinking: undefined, effort: "low" as const, fallback: true };
}

let client: Anthropic | null = null;

/** Same NDJSON stream as the audio path: text deltas, then one parsed "done" event. */
export function claudeStream(req: TextRequest, model: string, stt: Pick<DictateResult, "heard" | "sttMs">): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      const send = (e: StreamEvent) => controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      const started = Date.now();
      try {
        client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY?.trim(), maxRetries: 1 });
        const [id, variant] = model.split(":");
        const s = modelSettings(id);
        const stream = client.beta.messages.stream({
          model: id,
          ...(variant === "fast" ? { speed: "fast" as const } : {}),
          max_tokens: 4000,
          ...(s.fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
          ...(s.thinking ? { thinking: s.thinking } : {}),
          output_config: { effort: s.effort, format: jsonSchemaOutputFormat(RESPONSE_SCHEMA) },
          system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: userPrompt(req.lines, req.target, req.context, req.transcript) }],
        });
        let text = "";
        let firstTokenMs = 0;
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            if (!firstTokenMs) firstTokenMs = Date.now() - started;
            text += event.delta.text;
            send({ t: "delta", text: event.delta.text });
          }
        }
        const final = await stream.finalMessage();
        if (final.stop_reason === "refusal") throw new Error("The model declined this request");
        const parsed = parseModelJson(text);
        // The transcript is the transcriber's, not the model's retelling of it.
        send({ t: "done", result: { ...parsed, transcript: req.transcript, model: final.model, modelMs: Date.now() - started, ...stt }, firstTokenMs });
      } catch (e) {
        console.error("claude dictate failed", e);
        send({ t: "error", error: e instanceof Error ? e.message : "failed" });
      } finally {
        controller.close();
      }
    },
  });
}

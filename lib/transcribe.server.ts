import "server-only";
import type { SttSource } from "./types";

type Provider = { name: SttSource; configured(): boolean; transcribe(wav: Blob, signal: AbortSignal): Promise<string> };

/**
 * Sent without a Whisper prompt on purpose: given example sentences, Whisper
 * recites them for a cough or silence, and that lands as an equation. Unprompted
 * noise comes back as "Thank you", which Claude ignores.
 */
const MODEL = "whisper-large-v3-turbo";
const TIMEOUT_MS = 5000;

const env = (key: string) => process.env[key]?.trim() ?? "";

async function postJson(url: string, init: RequestInit): Promise<unknown> {
  const res = await fetch(url, { method: "POST", ...init });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
  return res.json();
}

const HACKCLUB_PROMPT =
  "Transcribe this recording of a student dictating math or giving spoken editing commands. Write exactly the words spoken, as words, not LaTeX and not symbols. Do not solve, correct or answer anything. If there is no speech (silence, a cough, humming, noise), reply with exactly NONE. Reply with the transcript only.";

const PROVIDERS: Record<SttSource, Provider> = {
  hackclub: {
    name: "hackclub",
    configured: () => !!env("HACKCLUB_AI_KEY"),
    async transcribe(wav, signal) {
      const data = Buffer.from(await wav.arrayBuffer()).toString("base64");
      const reply = (await postJson("https://ai.hackclub.com/proxy/v1/chat/completions", {
        headers: { Authorization: `Bearer ${env("HACKCLUB_AI_KEY")}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "mistralai/voxtral-small-24b-2507",
          temperature: 0,
          max_tokens: 1000,
          messages: [{ role: "user", content: [{ type: "text", text: HACKCLUB_PROMPT }, { type: "input_audio", input_audio: { data, format: "wav" } }] }],
        }),
        signal,
      })) as { choices?: { message?: { content?: unknown } }[] };
      const text = reply.choices?.[0]?.message?.content;
      // It sometimes says NONE to real speech, so NONE is a miss for the next provider to check.
      return typeof text === "string" && !/^\s*NONE\W*$/.test(text) ? text : "";
    },
  },
  groq: {
    name: "groq",
    configured: () => !!env("GROQ_API_KEY"),
    async transcribe(wav, signal) {
      const form = new FormData();
      form.append("file", wav, "take.wav");
      form.append("model", MODEL);
      form.append("language", "en");
      form.append("response_format", "json");
      form.append("temperature", "0");
      const data = (await postJson("https://api.groq.com/openai/v1/audio/transcriptions", {
        headers: { Authorization: `Bearer ${env("GROQ_API_KEY")}` },
        body: form,
        signal,
      })) as { text?: unknown };
      return typeof data.text === "string" ? data.text : "";
    },
  },
  cloudflare: {
    name: "cloudflare",
    configured: () => !!env("CLOUDFLARE_ACCOUNT_ID") && !!env("CLOUDFLARE_API_TOKEN"),
    async transcribe(wav, signal) {
      const audio = Buffer.from(await wav.arrayBuffer()).toString("base64");
      const data = (await postJson(`https://api.cloudflare.com/client/v4/accounts/${env("CLOUDFLARE_ACCOUNT_ID")}/ai/run/@cf/openai/${MODEL}`, {
        headers: { Authorization: `Bearer ${env("CLOUDFLARE_API_TOKEN")}`, "Content-Type": "application/json" },
        body: JSON.stringify({ audio, language: "en" }),
        signal,
      })) as { result?: { text?: unknown } };
      return typeof data.result?.text === "string" ? data.result.text : "";
    },
  },
};

function order(): Provider[] {
  const names = (env("STT_PROVIDERS") || "hackclub,groq,cloudflare").split(",").map((s) => s.trim());
  return names.filter((n): n is SttSource => Object.hasOwn(PROVIDERS, n)).map((n) => PROVIDERS[n]);
}

/**
 * Transcribe with the first configured free-tier provider that answers with
 * words. Any failure (402 or 429 means the free quota is spent) moves on to the
 * next; null means the caller should use the browser's transcript.
 */
export async function cloudTranscribe(wav: Blob): Promise<{ text: string; source: SttSource; ms: number } | null> {
  // Timed from the first attempt, so a provider that failed first counts toward the latency.
  const started = Date.now();
  for (const p of order()) {
    if (!p.configured()) continue;
    try {
      const text = (await p.transcribe(wav, AbortSignal.timeout(TIMEOUT_MS))).trim();
      if (text) return { text, source: p.name, ms: Date.now() - started };
      console.warn(`[stt] ${p.name}: empty transcript`);
    } catch (e) {
      console.warn(`[stt] ${p.name} failed: ${e instanceof Error ? e.message : e}`);
    }
  }
  return null;
}

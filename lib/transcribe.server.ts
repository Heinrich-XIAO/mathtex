import "server-only";
import type { SttSource } from "./types";

type Provider = { name: SttSource; configured(): boolean; transcribe(wav: Blob, signal: AbortSignal): Promise<string> };

/** Whisper treats the prompt as earlier speech to imitate, not as instructions. */
const MATH_PROMPT =
  "Spoken math dictation: dy dx equals x squared times x cubed. The integral from zero to pi of sine theta d theta. Square root of the quantity a plus b, all over two. Next line. Scratch that.";
const MODEL = "whisper-large-v3-turbo";
const TIMEOUT_MS = 5000;

const env = (key: string) => process.env[key]?.trim() ?? "";

async function postJson(url: string, init: RequestInit): Promise<unknown> {
  const res = await fetch(url, { method: "POST", ...init });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
  return res.json();
}

const PROVIDERS: Record<SttSource, Provider> = {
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
      form.append("prompt", MATH_PROMPT);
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
        body: JSON.stringify({ audio, language: "en", initial_prompt: MATH_PROMPT }),
        signal,
      })) as { result?: { text?: unknown } };
      return typeof data.result?.text === "string" ? data.result.text : "";
    },
  },
};

function order(): Provider[] {
  const names = (env("STT_PROVIDERS") || "groq,cloudflare").split(",").map((s) => s.trim());
  return names.filter((n): n is SttSource => Object.hasOwn(PROVIDERS, n)).map((n) => PROVIDERS[n]);
}

/**
 * Transcribe with the first configured free-tier provider that answers with
 * words. Any failure (a 429 means the free quota is spent) moves on to the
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

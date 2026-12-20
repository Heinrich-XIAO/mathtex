import { claudeStream, DEFAULT_CLAUDE_MODEL } from "@/lib/claude.server";
import { DEFAULT_MODEL, transcribeStream } from "@/lib/model.server";
import type { DictateRequest } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_AUDIO_B64 = 8_000_000; // ~4 min of 16 kHz mono WAV

export async function POST(request: Request) {
  const benchToken = process.env.BENCH_TOKEN;
  const isBench = !!benchToken && request.headers.get("x-bench-token") === benchToken;
  if (!isBench && !sameOrigin(request)) return Response.json({ error: "forbidden" }, { status: 403 });

  let body: DictateRequest & { transcript?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad json" }, { status: 400 });
  }
  const lines = Array.isArray(body.lines) ? body.lines.filter((l) => typeof l === "string").slice(-200) : [];
  const target = typeof body.target === "number" ? body.target : 0;
  const context = typeof body.context === "string" ? body.context.slice(0, 12000) : "";
  const override = isBench ? request.headers.get("x-model") : null;
  const headers = { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" };

  // Browsers with a speech recognizer send its transcript: Claude turns it into LaTeX.
  if (typeof body.transcript === "string") {
    const transcript = body.transcript.trim().slice(0, 4000);
    if (!transcript) return Response.json({ error: "empty transcript" }, { status: 400 });
    const model = override || process.env.CLAUDE_MODEL || DEFAULT_CLAUDE_MODEL;
    return new Response(claudeStream({ transcript, lines, target, context }, model), { headers });
  }

  // Otherwise the audio itself goes to an audio-capable model on OpenRouter.
  if (typeof body.audio !== "string" || !body.audio || body.audio.length > MAX_AUDIO_B64) {
    return Response.json({ error: "bad audio" }, { status: 400 });
  }
  const req: DictateRequest = { audio: body.audio, lines, target, context };
  const model = override || process.env.MODEL || DEFAULT_MODEL;
  return new Response(transcribeStream(req, model), { headers });
}

/** Interim guard until sign-in lands: only accept calls from the app's own pages. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return !!origin && !!host && new URL(origin).host === host;
}

import { claudeStream, DEFAULT_CLAUDE_MODEL } from "@/lib/claude.server";
import { cloudTranscribe } from "@/lib/transcribe.server";
import type { DictateRequest } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_AUDIO_BYTES = 4 * 1024 * 1024;

/**
 * Turn a take into LaTeX ops, streamed as NDJSON. The body is either JSON
 * (the browser recognizer's transcript) or multipart with the take's WAV as
 * `audio` and the same JSON fields as `meta`; audio is transcribed in the
 * cloud when a free-tier provider is available, else the transcript is used.
 */
export async function POST(request: Request) {
  const benchToken = process.env.BENCH_TOKEN;
  const isBench = !!benchToken && request.headers.get("x-bench-token") === benchToken;
  if (!isBench && !sameOrigin(request)) return Response.json({ error: "forbidden" }, { status: 403 });

  const take = await readTake(request);
  if (take instanceof Response) return take;
  const { audio, ...meta } = take;
  const stt = audio ? await cloudTranscribe(audio) : null;
  const transcript = (stt?.text ?? meta.transcript).trim().slice(0, 4000);
  if (!transcript) return Response.json({ error: "no words" }, { status: 400 });
  const model = (isBench && request.headers.get("x-model")) || process.env.CLAUDE_MODEL || DEFAULT_CLAUDE_MODEL;
  const heard = stt ? { heard: stt.source, sttMs: stt.ms } : { heard: "browser" as const, sttMs: 0 };
  return new Response(claudeStream({ ...meta, transcript }, model, heard), {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}

async function readTake(request: Request): Promise<(DictateRequest & { audio: Blob | null }) | Response> {
  let body: Record<string, unknown>;
  let audio: Blob | null = null;
  try {
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("audio");
      if (file instanceof Blob) audio = file;
      body = JSON.parse(String(form.get("meta") ?? "{}"));
    } else {
      body = await request.json();
    }
  } catch {
    return Response.json({ error: "bad body" }, { status: 400 });
  }
  if (audio && audio.size > MAX_AUDIO_BYTES) return Response.json({ error: "audio too large" }, { status: 413 });
  if (!body || typeof body !== "object") return Response.json({ error: "bad body" }, { status: 400 });
  return {
    audio,
    transcript: typeof body.transcript === "string" ? body.transcript : "",
    lines: Array.isArray(body.lines) ? body.lines.filter((l): l is string => typeof l === "string").slice(-200) : [],
    target: typeof body.target === "number" ? body.target : 0,
    context: typeof body.context === "string" ? body.context.slice(0, 12000) : "",
  };
}

/** Interim guard while there is no sign-in: only accept calls from the app's own pages. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return !!origin && !!host && new URL(origin).host === host;
}

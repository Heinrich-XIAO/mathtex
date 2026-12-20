import { DEFAULT_MODEL, transcribeStream } from "@/lib/model.server";
import type { DictateRequest } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_AUDIO_B64 = 8_000_000; // ~4 min of 16 kHz mono WAV

export async function POST(request: Request) {
  const benchToken = process.env.BENCH_TOKEN;
  const isBench = !!benchToken && request.headers.get("x-bench-token") === benchToken;
  if (!isBench && !sameOrigin(request)) return Response.json({ error: "forbidden" }, { status: 403 });

  let body: DictateRequest;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad json" }, { status: 400 });
  }
  if (typeof body.audio !== "string" || !body.audio || body.audio.length > MAX_AUDIO_B64) {
    return Response.json({ error: "bad audio" }, { status: 400 });
  }
  const req: DictateRequest = {
    audio: body.audio,
    lines: Array.isArray(body.lines) ? body.lines.filter((l) => typeof l === "string").slice(-200) : [],
    target: typeof body.target === "number" ? body.target : 0,
    context: typeof body.context === "string" ? body.context : "",
  };
  const override = isBench ? request.headers.get("x-model") : null;
  const model = override || process.env.MODEL || DEFAULT_MODEL;
  return new Response(transcribeStream(req, model), {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}

/** Interim guard until sign-in lands: only accept calls from the app's own pages. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return !!origin && !!host && new URL(origin).host === host;
}

import { claudeStream, DEFAULT_CLAUDE_MODEL } from "@/lib/claude.server";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Turn the browser's speech-recognizer transcript into LaTeX ops, streamed as NDJSON. */
export async function POST(request: Request) {
  const benchToken = process.env.BENCH_TOKEN;
  const isBench = !!benchToken && request.headers.get("x-bench-token") === benchToken;
  if (!isBench && !sameOrigin(request)) return Response.json({ error: "forbidden" }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad json" }, { status: 400 });
  }
  const transcript = typeof body.transcript === "string" ? body.transcript.trim().slice(0, 4000) : "";
  if (!transcript) return Response.json({ error: "empty transcript" }, { status: 400 });
  const lines = Array.isArray(body.lines) ? body.lines.filter((l): l is string => typeof l === "string").slice(-200) : [];
  const target = typeof body.target === "number" ? body.target : 0;
  const context = typeof body.context === "string" ? body.context.slice(0, 12000) : "";
  const model = (isBench && request.headers.get("x-model")) || process.env.CLAUDE_MODEL || DEFAULT_CLAUDE_MODEL;
  return new Response(claudeStream({ transcript, lines, target, context }, model), {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}

/** Interim guard while there is no sign-in: only accept calls from the app's own pages. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return !!origin && !!host && new URL(origin).host === host;
}

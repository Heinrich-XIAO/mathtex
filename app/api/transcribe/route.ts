import { MAX_AUDIO_BYTES, sameOrigin } from "@/lib/guard.server";
import { cloudTranscribe } from "@/lib/transcribe.server";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Transcribe a take while its key is still held. Answers null when no cloud provider heard words. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "forbidden" }, { status: 403 });
  const audio = await request.formData().then((f) => f.get("audio"), () => null);
  if (!(audio instanceof Blob)) return Response.json({ error: "bad body" }, { status: 400 });
  if (audio.size > MAX_AUDIO_BYTES) return Response.json({ error: "audio too large" }, { status: 413 });
  const stt = await cloudTranscribe(audio);
  return Response.json(stt && { text: stt.text, heard: stt.source, sttMs: stt.ms });
}

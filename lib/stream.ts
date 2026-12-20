import type { DictateResult } from "./types";

type Event = { t: "delta"; text: string } | { t: "done"; result: DictateResult; firstTokenMs: number } | { t: "error"; error: string };

/** Read the /api/dictate NDJSON stream, reporting the transcript as it forms. */
export async function readDictation(res: Response, onTranscript: (partial: string) => void): Promise<DictateResult & { firstTokenMs: number }> {
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? `HTTP ${res.status}`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (!line.trim()) continue;
      const e = JSON.parse(line) as Event;
      if (e.t === "error") throw new Error(e.error);
      if (e.t === "done") return { ...e.result, firstTokenMs: e.firstTokenMs };
      text += e.text;
      const partial = partialTranscript(text);
      if (partial) onTranscript(partial);
    }
  }
  throw new Error("Stream ended early");
}

/** Pull the (possibly unfinished) "transcript" string out of partial JSON. */
export function partialTranscript(json: string): string {
  const m = /"transcript"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(json);
  if (!m) return "";
  try {
    return JSON.parse(`"${m[1].replace(/\\$/, "")}"`);
  } catch {
    return m[1];
  }
}

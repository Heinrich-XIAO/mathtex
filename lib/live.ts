/**
 * The browser's own speech recognizer. While the key is held it streams a live
 * transcript to the UI; on release, `finish()` resolves with the final
 * transcript, which the server turns into LaTeX.
 */

type Result = ArrayLike<{ transcript: string }> & { isFinal: boolean };
type SR = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { results: ArrayLike<Result> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

/** How long to wait for the recognizer's final words after release. */
const FINISH_TIMEOUT_MS = 1500;

export type Transcriber = {
  available: boolean;
  start(): void;
  /** The final transcript, and the recognizer's error if it failed (e.g. "network", "not-allowed"). */
  finish(): Promise<{ text: string; error: string | null }>;
  cancel(): void;
};

export function liveTranscriber(onText: (text: string) => void): Transcriber {
  const g = globalThis as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  const Ctor = g.SpeechRecognition ?? g.webkitSpeechRecognition;
  if (!Ctor) return { available: false, start() {}, finish: async () => ({ text: "", error: null }), cancel() {} };

  let rec: SR | null = null;
  let holding = false;
  /** Text from recognizer sessions that already ended during this hold. */
  let committed = "";
  let current = "";
  let ended: (() => void) | null = null;
  let error: string | null = null;
  const text = () => `${committed} ${current}`.replace(/\s+/g, " ").trim();

  const open = () => {
    const r = new Ctor();
    r.continuous = true;
    r.interimResults = true;
    r.lang = "en-US";
    r.onresult = (e) => {
      let t = "";
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      current = t;
      onText(text());
    };
    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      error = e.error;
      console.warn("[mathtex] speech recognizer:", e.error);
    };
    r.onend = () => {
      committed = text();
      current = "";
      // Chrome ends a session after a pause; keep listening while the key is still held.
      if (holding && rec === r && !error) {
        try {
          r.start();
          return;
        } catch {}
      }
      ended?.();
    };
    rec = r;
    r.start();
  };

  return {
    available: true,
    start() {
      holding = true;
      error = null;
      committed = "";
      current = "";
      try {
        open();
      } catch (e) {
        console.warn("[mathtex] speech recognizer failed to start", e);
      }
    },
    finish() {
      holding = false;
      const r = rec;
      if (!r) return Promise.resolve({ text: text(), error });
      return new Promise((resolve) => {
        const timer = setTimeout(() => done(), FINISH_TIMEOUT_MS);
        const done = () => {
          clearTimeout(timer);
          ended = null;
          rec = null;
          resolve({ text: text(), error });
        };
        ended = done;
        try {
          r.stop();
        } catch {
          done();
        }
      });
    },
    cancel() {
      holding = false;
      ended = null;
      try {
        rec?.abort();
      } catch {}
      rec = null;
    },
  };
}

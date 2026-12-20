/**
 * Provisional transcript while the key is held, using the browser's own speech
 * recognizer where one exists. It is only feedback: the final result always
 * comes from the server model on release.
 */

type SR = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

export function liveTranscriber(onText: (text: string) => void) {
  const Ctor = (globalThis as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR })
    .SpeechRecognition ?? (globalThis as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition;
  // iOS Safari's recognizer fights getUserMedia for the mic; skip it there.
  const ios = typeof navigator !== "undefined" && /iPad|iPhone|iPod/.test(navigator.userAgent);
  if (!Ctor || ios) return { start() {}, stop() {} };
  let rec: SR | null = null;
  return {
    start() {
      try {
        rec = new Ctor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = "en-US";
        rec.onresult = (e) => {
          let text = "";
          for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
          onText(text.trim());
        };
        rec.onerror = () => {};
        rec.start();
      } catch {
        rec = null;
      }
    },
    stop() {
      try {
        rec?.abort();
      } catch {}
      rec = null;
    },
  };
}

/**
 * Push-to-talk recorder. Listens to the mic through an AudioWorklet while the
 * key is held, so the pill can show a live level, a silent take can be
 * discarded before anything is sent, and the take can go to the server as a
 * 16 kHz WAV for cloud transcription. When the speaker pauses, the audio so far
 * is handed out early, so its transcript can be ready by release. The mic stays open for a short while
 * after a take so the next press starts instantly, then it is released.
 */
import { encodeWav16k } from "./wav";

const WORKLET = `
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("tap", Tap);
`;

const KEEP_WARM_MS = 20000;
/** Longer takes send no audio, which keeps the request under Vercel's 4.5 MB body limit. */
const MAX_WAV_MS = 120000;
/** Quieter than this counts as a pause; below the voice threshold, so soft speech isn't taken for one. */
const QUIET_RMS = 0.005;
const PAUSE_MS = 300;
/** Each pause resends the take from its start, so long takes stop handing out early audio. */
const MAX_EARLY_MS = 30000;

export type Take = {
  durationMs: number;
  /** Fraction of audio blocks with voice-level energy. */
  voicedRatio: number;
  peak: number;
  /** The whole take as 16 kHz mono 16-bit WAV, or null when it ran past MAX_WAV_MS. */
  wav: Blob | null;
  /** True when nothing was said after the last `onPause`, so that audio already held every word. */
  settled: boolean;
};

/** `quiet`: samples since the last sound. `unsent`: something was said since the last `onPause`. */
const newFrames = () => ({ voiced: 0, total: 0, peak: 0, samples: 0, quiet: 0, unsent: true });

export class Recorder {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  /** Stats per audio block (128 samples) for the current take. */
  private frames = newFrames();
  private blocks: Float32Array[] = [];
  private recording = false;
  private coolTimer: ReturnType<typeof setTimeout> | null = null;
  /** Live input level 0..1 for the UI meter. */
  level = 0;

  /** `onPause` gets the take so far each time the speaker pauses after saying something new. */
  constructor(private onPause: (wav: Blob) => void) {}

  async start(): Promise<void> {
    if (this.coolTimer) clearTimeout(this.coolTimer);
    this.frames = newFrames();
    this.blocks = [];
    this.recording = true;
    await this.ensureOpen();
    if (this.ctx?.state === "suspended") await this.ctx.resume();
  }

  private async ensureOpen() {
    if (this.stream && this.stream.getAudioTracks().some((t) => t.readyState === "live") && this.ctx && this.node) return;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    this.ctx = new AudioContext();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
    await this.ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, "tap");
    this.node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      const data = e.data;
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      const rms = Math.sqrt(sum / data.length);
      this.level = this.level * 0.7 + Math.min(1, rms * 6) * 0.3;
      if (this.recording) {
        const f = this.frames;
        if (this.ctx && f.samples <= (this.ctx.sampleRate * MAX_WAV_MS) / 1000) this.blocks.push(data);
        f.samples += data.length;
        f.total++;
        if (rms > 0.01) f.voiced++;
        for (let i = 0; i < data.length; i++) f.peak = Math.max(f.peak, Math.abs(data[i]));
        if (rms > QUIET_RMS) {
          f.quiet = 0;
          f.unsent = true;
        } else f.quiet += data.length;
        const rate = this.ctx?.sampleRate ?? Infinity;
        if (f.unsent && f.voiced && f.quiet >= (rate * PAUSE_MS) / 1000 && f.samples <= (rate * MAX_EARLY_MS) / 1000) {
          f.unsent = false;
          this.onPause(this.encode(rate));
        }
      }
    };
    this.source.connect(this.node);
    // Some browsers only pull audio through nodes that reach the destination.
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    this.node.connect(mute).connect(this.ctx.destination);
  }

  private encode(rate: number) {
    return new Blob([encodeWav16k(this.blocks, rate)], { type: "audio/wav" });
  }

  stop(): Take | null {
    if (!this.recording) return null;
    this.recording = false;
    this.coolTimer = setTimeout(() => this.close(), KEEP_WARM_MS);
    if (!this.ctx) return null;
    const f = this.frames;
    const durationMs = (f.samples / this.ctx.sampleRate) * 1000;
    const wav = durationMs > MAX_WAV_MS ? null : this.encode(this.ctx.sampleRate);
    this.blocks = [];
    return { durationMs, voicedRatio: f.total ? f.voiced / f.total : 0, peak: f.peak, wav, settled: !f.unsent };
  }

  cancel() {
    this.recording = false;
    this.blocks = [];
  }

  close() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.source?.disconnect();
    this.node?.disconnect();
    void this.ctx?.close();
    this.stream = null;
    this.ctx = null;
    this.node = null;
    this.source = null;
    this.level = 0;
  }
}

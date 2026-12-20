/**
 * Push-to-talk level meter and silence check. Listens to the mic through an
 * AudioWorklet while the key is held so the pill can show a live level and a
 * silent take can be discarded before anything is sent. (Speech itself goes
 * through the browser's recognizer.) The mic stays open for a short while
 * after a take so the next press starts instantly, then it is released.
 */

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

export type Take = {
  durationMs: number;
  /** Fraction of audio blocks with voice-level energy. */
  voicedRatio: number;
  peak: number;
};

export class Recorder {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  /** Stats per audio block (128 samples) for the current take; the audio itself is not kept. */
  private frames = { voiced: 0, total: 0, peak: 0, samples: 0 };
  private recording = false;
  private coolTimer: ReturnType<typeof setTimeout> | null = null;
  /** Live input level 0..1 for the UI meter. */
  level = 0;

  async start(): Promise<void> {
    if (this.coolTimer) clearTimeout(this.coolTimer);
    this.frames = { voiced: 0, total: 0, peak: 0, samples: 0 };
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
        f.samples += data.length;
        f.total++;
        if (rms > 0.01) f.voiced++;
        for (let i = 0; i < data.length; i++) f.peak = Math.max(f.peak, Math.abs(data[i]));
      }
    };
    this.source.connect(this.node);
    // Some browsers only pull audio through nodes that reach the destination.
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    this.node.connect(mute).connect(this.ctx.destination);
  }

  stop(): Take | null {
    if (!this.recording) return null;
    this.recording = false;
    this.coolTimer = setTimeout(() => this.close(), KEEP_WARM_MS);
    if (!this.ctx) return null;
    const f = this.frames;
    return { durationMs: (f.samples / this.ctx.sampleRate) * 1000, voicedRatio: f.total ? f.voiced / f.total : 0, peak: f.peak };
  }

  cancel() {
    this.recording = false;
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

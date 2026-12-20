/**
 * Push-to-talk capture. Records raw PCM through an AudioWorklet and encodes a
 * 16 kHz mono WAV on release. The whole take is kept: no silence trimming.
 * The mic stays open for a short while after a take so the next press starts
 * instantly, then it is released.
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

const TARGET_RATE = 16000;
const KEEP_WARM_MS = 20000;

export type Take = {
  wavBase64: string;
  durationMs: number;
  /** Fraction of 20 ms frames that look like voice energy. */
  voicedRatio: number;
  peak: number;
};

export class Recorder {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private chunks: Float32Array[] = [];
  private recording = false;
  private coolTimer: ReturnType<typeof setTimeout> | null = null;
  /** Live input level 0..1 for the UI meter. */
  level = 0;

  async start(): Promise<void> {
    if (this.coolTimer) clearTimeout(this.coolTimer);
    this.chunks = [];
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
      this.level = this.level * 0.7 + Math.min(1, Math.sqrt(sum / data.length) * 6) * 0.3;
      if (this.recording) this.chunks.push(data);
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
    const rate = this.ctx.sampleRate;
    const total = this.chunks.reduce((n, c) => n + c.length, 0);
    const pcm = new Float32Array(total);
    let off = 0;
    for (const c of this.chunks) {
      pcm.set(c, off);
      off += c.length;
    }
    this.chunks = [];
    const down = downsample(pcm, rate, TARGET_RATE);
    const { voicedRatio, peak } = analyse(down, TARGET_RATE);
    return { wavBase64: toBase64(encodeWav(down, TARGET_RATE)), durationMs: (down.length / TARGET_RATE) * 1000, voicedRatio, peak };
  }

  cancel() {
    this.recording = false;
    this.chunks = [];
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

function downsample(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return input;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    // Box filter over the source window: cheap anti-aliasing.
    const a = Math.floor(i * ratio);
    const b = Math.min(input.length, Math.floor((i + 1) * ratio));
    let s = 0;
    for (let j = a; j < b; j++) s += input[j];
    out[i] = s / Math.max(1, b - a);
  }
  return out;
}

function analyse(pcm: Float32Array, rate: number) {
  const frame = Math.round(rate * 0.02);
  let voiced = 0;
  let frames = 0;
  let peak = 0;
  for (let i = 0; i + frame <= pcm.length; i += frame) {
    let sum = 0;
    for (let j = i; j < i + frame; j++) {
      sum += pcm[j] * pcm[j];
      peak = Math.max(peak, Math.abs(pcm[j]));
    }
    if (Math.sqrt(sum / frame) > 0.01) voiced++;
    frames++;
  }
  return { voicedRatio: frames ? voiced / frames : 0, peak };
}

function encodeWav(pcm: Float32Array, rate: number): Uint8Array {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + pcm.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buf);
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

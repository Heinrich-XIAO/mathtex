export const WAV_RATE = 16000;

/** Downsample Float32 blocks from `fromRate` to 16 kHz and encode them as mono 16-bit PCM WAV. */
export function encodeWav16k(blocks: Float32Array[], fromRate: number): ArrayBuffer {
  const total = blocks.reduce((n, b) => n + b.length, 0);
  const input = new Float32Array(total);
  let offset = 0;
  for (const b of blocks) {
    input.set(b, offset);
    offset += b.length;
  }
  const ratio = fromRate / WAV_RATE;
  const count = Math.floor(total / ratio);
  const buf = new ArrayBuffer(44 + count * 2);
  const v = new DataView(buf);
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, "RIFF");
  v.setUint32(4, 36 + count * 2, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, WAV_RATE, true);
  v.setUint32(28, WAV_RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  ascii(36, "data");
  v.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i++) {
    // Averaging each output sample's span of input is a cheap low-pass that keeps aliasing out of the speech band.
    const from = Math.floor(i * ratio);
    const to = Math.max(from + 1, Math.min(total, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = from; j < to; j++) sum += input[j];
    const s = Math.max(-1, Math.min(1, sum / (to - from)));
    v.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return buf;
}

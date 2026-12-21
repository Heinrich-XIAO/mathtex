import { describe, expect, it } from "vitest";
import { encodeWav16k } from "./wav";

const text = (v: DataView, at: number, n: number) => String.fromCharCode(...Array.from({ length: n }, (_, i) => v.getUint8(at + i)));

describe("encodeWav16k", () => {
  it("writes a 16 kHz mono 16-bit header and downsamples 48 kHz by three", () => {
    const blocks = [new Float32Array(128).fill(0.5), new Float32Array(128).fill(-0.5), new Float32Array(32).fill(1)];
    const buf = encodeWav16k(blocks, 48000);
    const v = new DataView(buf);
    expect(text(v, 0, 4)).toBe("RIFF");
    expect(text(v, 8, 8)).toBe("WAVEfmt ");
    expect(v.getUint16(20, true)).toBe(1);
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(16000);
    expect(v.getUint32(28, true)).toBe(32000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(text(v, 36, 4)).toBe("data");
    expect(v.getUint32(40, true)).toBe(96 * 2);
    expect(v.getUint32(4, true)).toBe(36 + 96 * 2);
    expect(buf.byteLength).toBe(44 + 96 * 2);
    expect(v.getInt16(44, true)).toBe(Math.round(0.5 * 32767));
    expect(v.getInt16(44 + 95 * 2, true)).toBe(32767);
  });

  it("passes 16 kHz input through sample for sample", () => {
    const v = new DataView(encodeWav16k([new Float32Array([0, 1, -1, 2])], 16000));
    expect(v.getUint32(40, true)).toBe(8);
    expect([0, 1, 2, 3].map((i) => v.getInt16(44 + i * 2, true))).toEqual([0, 32767, -32767, 32767]);
  });
});

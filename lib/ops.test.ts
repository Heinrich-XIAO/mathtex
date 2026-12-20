import { describe, expect, it } from "vitest";
import { applyOps } from "./ops";
import type { Line } from "./types";

const line = (id: string, latex: string): Line => ({ id, latex, transcript: "", uncertain: false, note: "", createdAt: 0 });

describe("applyOps", () => {
  it("resolves line numbers against the original lines", () => {
    const lines = [line("a", "1"), line("b", "2"), line("c", "3")];
    const out = applyOps(lines, [
      { op: "delete", line: 1 },
      { op: "replace", line: 3, latex: "z", uncertain: true, note: "?" },
      { op: "add", latex: "4", uncertain: false, note: "" },
    ], "t");
    expect(out.map((l) => l.latex)).toEqual(["2", "z", "4"]);
    expect(out[1].uncertain).toBe(true);
  });
  it("ignores ops on lines that do not exist", () => {
    expect(applyOps([line("a", "1")], [{ op: "delete", line: 5 }], "t")).toHaveLength(1);
  });
});

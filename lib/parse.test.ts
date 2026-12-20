import { describe, expect, it } from "vitest";
import { parseModelJson } from "./parse";

describe("parseModelJson", () => {
  it("reads ops and strips math delimiters", () => {
    const r = parseModelJson('```json\n{"transcript":"x","ignore":false,"ops":[{"op":"add","line":0,"latex":"$x^{2}$","uncertain":false,"note":""}]}\n```');
    expect(r.ops).toEqual([{ op: "add", latex: "x^{2}", uncertain: false, note: "" }]);
  });
  it("drops ops that make no sense and treats an empty reply as ignore", () => {
    expect(parseModelJson('{"transcript":"","ops":[{"op":"replace","line":0,"latex":"x"}]}')).toEqual({ transcript: "", ignore: true, ops: [] });
  });
  it("clears ops when the model says ignore", () => {
    expect(parseModelJson('{"transcript":"cough","ignore":true,"ops":[{"op":"add","latex":"x"}]}').ops).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { splitAtRelations } from "./segments";

describe("splitAtRelations", () => {
  it("never leaves the left-hand side alone", () => {
    expect(splitAtRelations("x = \\frac{a+b}{c}")).toEqual(["x = \\frac{a+b}{c}"]);
    expect(splitAtRelations("x = a + b = c")).toEqual(["x = a + b", "= c"]);
  });
  it("ignores relations inside groups", () => {
    expect(splitAtRelations("\\sum_{n=1}^{\\infty} a_n = S")).toEqual(["\\sum_{n=1}^{\\infty} a_n = S"]);
    expect(splitAtRelations("f\\left(x=1\\right) = 2 \\implies y = 3")).toEqual(["f\\left(x=1\\right) = 2", "\\implies y", "= 3"]);
  });
  it("does not split on commands that merely start with a relation name", () => {
    expect(splitAtRelations("\\int x \\, dx = \\infty")).toEqual(["\\int x \\, dx = \\infty"]);
  });
});

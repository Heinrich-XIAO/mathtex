import { describe, expect, it } from "vitest";
import { mergeRemote, type RemoteDoc, type SyncedState } from "./merge";
import type { Doc } from "./types";

const doc = (id: string, updatedAt: number, extra: Partial<Doc> = {}): Doc => ({ id, name: id, lines: [], context: "x", createdAt: 0, updatedAt, ...extra });
const row = (id: string, updatedAt: number, deleted = false): RemoteDoc => ({ docId: id, name: `${id}-remote`, lines: [], context: "x", createdAt: 0, updatedAt, deleted });
const state = (docs: Doc[], tombstones: Record<string, number> = {}): SyncedState => ({ docs, currentId: docs[0]?.id ?? "", tombstones });

describe("mergeRemote", () => {
  it("takes newer server copies and keeps newer local ones", () => {
    const s = mergeRemote(state([doc("a", 5), doc("b", 9)]), [row("a", 7), row("b", 8)], false);
    expect(s.docs.find((d) => d.id === "a")?.name).toBe("a-remote");
    expect(s.docs.find((d) => d.id === "b")?.name).toBe("b");
  });
  it("adds documents created on another device", () => {
    expect(mergeRemote(state([doc("a", 1)]), [row("c", 3)], false).docs.map((d) => d.id).sort()).toEqual(["a", "c"]);
  });
  it("applies remote deletes and does not resurrect local deletes", () => {
    expect(mergeRemote(state([doc("a", 1)]), [row("a", 2, true)], false).docs).toHaveLength(0);
    const s = mergeRemote(state([], { a: 5 }), [row("a", 3)], false);
    expect(s.docs).toHaveLength(0);
    expect(s.tombstones).toEqual({ a: 5 });
  });
  it("clears a tombstone once the server has the delete", () => {
    expect(mergeRemote(state([], { a: 5 }), [row("a", 5, true)], false).tombstones).toEqual({});
  });
  it("drops an untouched blank document on the first snapshot only", () => {
    const blank = doc("blank", 0, { context: "" });
    expect(mergeRemote(state([blank]), [row("a", 3)], true).docs.map((d) => d.id)).toEqual(["a"]);
    expect(mergeRemote(state([blank]), [row("a", 3)], false).docs.map((d) => d.id).sort()).toEqual(["a", "blank"]);
  });
  it("returns the same state when nothing changed", () => {
    const s = state([doc("a", 5)]);
    expect(mergeRemote(s, [row("a", 5)], false)).toBe(s);
  });
});

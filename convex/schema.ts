import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const line = v.object({
  id: v.string(),
  latex: v.string(),
  transcript: v.string(),
  uncertain: v.boolean(),
  note: v.string(),
  createdAt: v.number(),
  verdict: v.optional(v.union(v.literal("right"), v.literal("wrong"))),
});

export default defineSchema({
  // One row per document. `workspace` is an unguessable id the browser makes;
  // it stands in for an account until sign-in exists.
  v2_docs: defineTable({
    workspace: v.string(),
    docId: v.string(),
    name: v.string(),
    lines: v.array(line),
    context: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    /** Tombstone, so a delete on one device removes the document everywhere. */
    deleted: v.boolean(),
  })
    .index("by_workspace", ["workspace"])
    .index("by_workspace_doc", ["workspace", "docId"]),

  // Right/wrong judgements on dictated lines, for tracking accuracy over time.
  v2_verdicts: defineTable({
    workspace: v.string(),
    verdictId: v.string(),
    docId: v.string(),
    lineId: v.string(),
    latex: v.string(),
    transcript: v.string(),
    model: v.string(),
    right: v.boolean(),
    reason: v.string(),
    decisionMs: v.number(),
    createdAt: v.number(),
  })
    .index("by_workspace", ["workspace"])
    .index("by_verdict", ["verdictId"]),
});

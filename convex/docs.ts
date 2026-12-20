import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { line } from "./schema";

const workspace = v.string();

function checkWorkspace(w: string) {
  if (w.length < 32) throw new Error("bad workspace id");
}

/** Every document in a workspace, tombstones included, so deletes propagate. */
export const list = query({
  args: { workspace },
  handler: async (ctx, { workspace }) => {
    checkWorkspace(workspace);
    return await ctx.db.query("v2_docs").withIndex("by_workspace", (q) => q.eq("workspace", workspace)).take(2000);
  },
});

/** Last write wins per document: a write older than the stored copy is ignored. */
export const upsert = mutation({
  args: {
    workspace,
    doc: v.object({
      docId: v.string(),
      name: v.string(),
      lines: v.array(line),
      context: v.string(),
      createdAt: v.number(),
      updatedAt: v.number(),
      deleted: v.boolean(),
    }),
  },
  handler: async (ctx, { workspace, doc }) => {
    checkWorkspace(workspace);
    const existing = await ctx.db
      .query("v2_docs")
      .withIndex("by_workspace_doc", (q) => q.eq("workspace", workspace).eq("docId", doc.docId))
      .unique();
    if (!existing) return await ctx.db.insert("v2_docs", { workspace, ...doc });
    if (existing.updatedAt >= doc.updatedAt) return existing._id;
    await ctx.db.patch("v2_docs", existing._id, doc);
    return existing._id;
  },
});

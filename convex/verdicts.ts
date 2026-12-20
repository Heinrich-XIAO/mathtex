import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

const verdict = v.object({
  id: v.string(),
  docId: v.string(),
  lineId: v.string(),
  latex: v.string(),
  transcript: v.string(),
  model: v.string(),
  right: v.boolean(),
  reason: v.string(),
  decisionMs: v.number(),
  createdAt: v.number(),
});

/** Store verdicts; resending one already stored is a no-op. */
export const add = mutation({
  args: { workspace: v.string(), verdicts: v.array(verdict) },
  handler: async (ctx, { workspace, verdicts }) => {
    if (workspace.length < 32) throw new Error("bad workspace id");
    for (const { id, ...rest } of verdicts) {
      const dup = await ctx.db.query("v2_verdicts").withIndex("by_verdict", (q) => q.eq("verdictId", id)).first();
      if (!dup) await ctx.db.insert("v2_verdicts", { workspace, verdictId: id, ...rest });
    }
  },
});

/** Accuracy over the latest 5000 verdicts, per model, for tracking dictation quality. */
export const stats = query({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("v2_verdicts").order("desc").take(5000);
    const byModel: Record<string, { right: number; total: number; medianDecisionMs: number }> = {};
    const groups = new Map<string, typeof all>();
    for (const v of all) groups.set(v.model, [...(groups.get(v.model) ?? []), v]);
    for (const [model, vs] of groups) {
      const ms = vs.map((v) => v.decisionMs).sort((a, b) => a - b);
      byModel[model] = { right: vs.filter((v) => v.right).length, total: vs.length, medianDecisionMs: ms[Math.floor(ms.length / 2)] ?? 0 };
    }
    return { total: all.length, right: all.filter((v) => v.right).length, byModel };
  },
});

import type { Line, Op } from "./types";

export function newId(): string {
  return crypto.randomUUID();
}

/**
 * Apply model ops to a document's lines. Line numbers refer to the lines as they
 * were sent (sentIds), so they are resolved to ids before anything moves; lines
 * the student removed meanwhile are skipped.
 */
export function applyOps(lines: Line[], ops: Op[], transcript: string, sentIds = lines.map((l) => l.id), now = Date.now()): Line[] {
  const byNumber = (n: number) => sentIds[n - 1];
  const deletes = new Set<string>();
  const replaces = new Map<string, Extract<Op, { op: "replace" }>>();
  const adds: Line[] = [];
  for (const op of ops) {
    if (op.op === "add") {
      if (!op.latex.trim()) continue;
      adds.push({ id: newId(), latex: op.latex.trim(), transcript, uncertain: op.uncertain, note: op.note, createdAt: now });
    } else {
      const id = byNumber(op.line);
      if (!id) continue;
      if (op.op === "delete") deletes.add(id);
      else if (op.latex.trim()) replaces.set(id, op);
    }
  }
  const out: Line[] = [];
  for (const line of lines) {
    if (deletes.has(line.id)) continue;
    const r = replaces.get(line.id);
    out.push(r ? { ...line, latex: r.latex.trim(), transcript, uncertain: r.uncertain, note: r.note } : line);
  }
  return out.concat(adds);
}

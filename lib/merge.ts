import type { Doc } from "./types";

/** A document row as stored in Convex. */
export type RemoteDoc = Omit<Doc, "id"> & { docId: string; deleted: boolean };

export type SyncedState = { docs: Doc[]; currentId: string; tombstones: Record<string, number> };

/** A document nobody has touched yet (the default blank one); never worth syncing. */
export const untouched = (d: Doc) => d.lines.length === 0 && !d.context && d.createdAt === d.updatedAt;

/**
 * Fold a server snapshot into local state, last write wins per document.
 * Local edits newer than the server copy are kept (the sync pushes them).
 * On the first snapshot, an untouched blank local document gives way to the
 * workspace's real documents.
 */
export function mergeRemote<S extends SyncedState>(s: S, rows: RemoteDoc[], first: boolean): S {
  let changed = false;
  const byId = new Map(s.docs.map((d) => [d.id, d]));
  const tombstones = { ...s.tombstones };
  for (const row of rows) {
    const local = byId.get(row.docId);
    const tomb = tombstones[row.docId];
    if (row.deleted) {
      if (tomb !== undefined && tomb <= row.updatedAt) {
        delete tombstones[row.docId];
        changed = true;
      }
      if (local && local.updatedAt <= row.updatedAt) {
        byId.delete(row.docId);
        changed = true;
      }
    } else if (tomb !== undefined && tomb >= row.updatedAt) {
      continue; // deleted here after the server's copy; the push will delete it there
    } else if (!local || row.updatedAt > local.updatedAt) {
      const { docId, deleted: _, ...rest } = row;
      byId.set(docId, { ...rest, id: docId });
      changed = true;
    }
  }
  const serverIds = new Set(rows.filter((r) => !r.deleted).map((r) => r.docId));
  if (first && serverIds.size) {
    for (const d of [...byId.values()]) {
      if (!serverIds.has(d.id) && untouched(d)) {
        byId.delete(d.id);
        changed = true;
      }
    }
  }
  if (!changed) return s;
  const docs = [...byId.values()];
  const currentId = byId.has(s.currentId) ? s.currentId : [...docs].sort((a, b) => b.updatedAt - a.updatedAt)[0]?.id ?? "";
  return { ...s, docs, currentId, tombstones };
}

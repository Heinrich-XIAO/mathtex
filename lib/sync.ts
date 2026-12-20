"use client";
import { ConvexClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { untouched, type RemoteDoc } from "./merge";
import { applyRemote, getState, onChange } from "./store";
import { onVerdict, pendingVerdicts, setPendingVerdicts } from "./verdicts";

const WORKSPACE_KEY = "mathtex:v2:workspace";
const PUSH_DELAY_MS = 400;

/**
 * The workspace id stands in for an account until sign-in exists: documents
 * sync between every browser that holds it. Opening ?w=<id> adopts that
 * workspace (the "open on another device" link); local documents join it.
 */
export function workspaceId(): string {
  const fromUrl = new URLSearchParams(location.search).get("w");
  if (fromUrl && /^[0-9a-f-]{32,}$/i.test(fromUrl)) {
    localStorage.setItem(WORKSPACE_KEY, fromUrl);
    history.replaceState(null, "", location.pathname);
  }
  let id = localStorage.getItem(WORKSPACE_KEY);
  if (!id) {
    id = crypto.randomUUID() + crypto.randomUUID().slice(0, 8);
    localStorage.setItem(WORKSPACE_KEY, id);
  }
  return id;
}

export function deviceLink(): string {
  return `${location.origin}/?w=${workspaceId()}`;
}

export type SyncStatus = "off" | "connecting" | "synced" | "saving" | "error";
const statusListeners = new Set<(s: SyncStatus) => void>();
let status: SyncStatus = "off";
const setStatus = (s: SyncStatus) => {
  status = s;
  statusListeners.forEach((l) => l(s));
};
export const getSyncStatus = () => status;
export function onSyncStatus(fn: (s: SyncStatus) => void) {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
}

let started = false;

/** Start two-way sync with Convex. Without a Convex URL the app stays local-only. */
export function startSync() {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (started || !url) return;
  started = true;
  const workspace = workspaceId();
  const client = new ConvexClient(url);
  /** Server updatedAt per document, as last seen in a snapshot. */
  const server = new Map<string, number>();
  /** updatedAt already sent per document, so a write isn't repeated while in flight. */
  const sent = new Map<string, number>();
  let first = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  setStatus("connecting");

  const push = async () => {
    timer = null;
    const s = getState();
    const writes: { docId: string; name: string; lines: RemoteDoc["lines"]; context: string; createdAt: number; updatedAt: number; deleted: boolean }[] = [];
    for (const d of s.docs) {
      const known = Math.max(server.get(d.id) ?? -1, sent.get(d.id) ?? -1);
      if (d.updatedAt <= known || (!server.has(d.id) && untouched(d))) continue;
      writes.push({ docId: d.id, name: d.name, lines: d.lines, context: d.context, createdAt: d.createdAt, updatedAt: d.updatedAt, deleted: false });
    }
    for (const [id, at] of Object.entries(s.tombstones)) {
      if (Math.max(server.get(id) ?? -1, sent.get(id) ?? -1) >= at) continue;
      writes.push({ docId: id, name: "", lines: [], context: "", createdAt: at, updatedAt: at, deleted: true });
    }
    if (!writes.length) return;
    setStatus("saving");
    try {
      await Promise.all(writes.map((doc) => (sent.set(doc.docId, doc.updatedAt), client.mutation(api.docs.upsert, { workspace, doc }))));
      setStatus("synced");
    } catch (e) {
      console.error("[mathtex] sync failed", e);
      writes.forEach((w) => sent.delete(w.docId));
      setStatus("error");
      schedule(3000);
    }
  };
  const schedule = (ms = PUSH_DELAY_MS) => {
    if (!timer) timer = setTimeout(push, ms);
  };

  client.onUpdate(api.docs.list, { workspace }, (rows) => {
    for (const r of rows) server.set(r.docId, r.updatedAt);
    applyRemote(rows.map(({ _id, _creationTime, workspace: _, ...r }) => r), first);
    first = false;
    if (status !== "saving") setStatus("synced");
    schedule();
  });
  onChange(() => schedule());

  let flushing = false;
  const flushVerdicts = async () => {
    const queue = pendingVerdicts();
    if (flushing || !queue.length) return;
    flushing = true;
    try {
      const batch = queue.slice(0, 50);
      await client.mutation(api.verdicts.add, { workspace, verdicts: batch.map(({ id, docId, lineId, latex, transcript, model, right, reason, decisionMs, createdAt }) => ({ id, docId, lineId, latex, transcript, model, right, reason, decisionMs, createdAt })) });
      const done = new Set(batch.map((v) => v.id));
      setPendingVerdicts(pendingVerdicts().filter((v) => !done.has(v.id)));
    } catch (e) {
      console.error("[mathtex] verdict upload failed", e);
    } finally {
      flushing = false;
    }
    if (pendingVerdicts().length) setTimeout(flushVerdicts, 2000);
  };
  onVerdict(() => void flushVerdicts());
  void flushVerdicts();
}

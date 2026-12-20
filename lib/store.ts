"use client";
import { useSyncExternalStore } from "react";
import { mergeRemote, type RemoteDoc } from "./merge";
import { newId } from "./ops";
import type { Doc, Line } from "./types";

type History = { past: Line[][]; future: Line[][] };
export type State = {
  docs: Doc[];
  currentId: string;
  history: Record<string, History>;
  /** Deleted document ids (with when) not yet confirmed deleted on the server. */
  tombstones: Record<string, number>;
};

const KEY = "mathtex:v2:state";
const HISTORY_CAP = 100;

export function defaultDocName(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function blankDoc(): Doc {
  const now = Date.now();
  return { id: newId(), name: defaultDocName(), lines: [], context: "", createdAt: now, updatedAt: now };
}

function load(): State {
  if (typeof localStorage !== "undefined") {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as State | null;
      if (s && Array.isArray(s.docs) && s.docs.length) {
        return { docs: s.docs, currentId: s.docs.some((d) => d.id === s.currentId) ? s.currentId : s.docs[0].id, history: s.history ?? {}, tombstones: s.tombstones ?? {} };
      }
    } catch {}
  }
  const d = blankDoc();
  return { docs: [d], currentId: d.id, history: {}, tombstones: {} };
}

let state: State | null = null;
const listeners = new Set<() => void>();
const changeHooks = new Set<(prev: State, next: State) => void>();

export function getState(): State {
  if (!state) {
    state = load();
    save(state);
  }
  return state;
}

function save(s: State) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}

export function setState(fn: (s: State) => State) {
  const prev = getState();
  const next = fn(prev);
  if (next === prev) return;
  state = next;
  save(next);
  changeHooks.forEach((h) => h(prev, next));
  listeners.forEach((l) => l());
}

export function onChange(hook: (prev: State, next: State) => void) {
  changeHooks.add(hook);
  return () => changeHooks.delete(hook);
}

export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => select(getState()),
    () => select(getState()),
  );
}

/** Fold a server snapshot in; an empty result gets a fresh blank document. */
export function applyRemote(rows: RemoteDoc[], first: boolean) {
  setState((s) => {
    const next = mergeRemote(s, rows, first);
    if (next === s || next.docs.length) return next;
    const d = blankDoc();
    return { ...next, docs: [d], currentId: d.id };
  });
}

export const currentDoc = (s: State) => s.docs.find((d) => d.id === s.currentId) ?? s.docs[0];

function patchDoc(s: State, id: string, patch: Partial<Doc>): State {
  return { ...s, docs: s.docs.map((d) => (d.id === id ? { ...d, ...patch, updatedAt: Date.now() } : d)) };
}

/** Change a document's lines and record the previous lines for undo. */
export function commitLines(docId: string, fn: (lines: Line[]) => Line[]) {
  setState((s) => {
    const doc = s.docs.find((d) => d.id === docId);
    if (!doc) return s;
    const lines = fn(doc.lines);
    if (lines === doc.lines) return s;
    const h = s.history[docId] ?? { past: [], future: [] };
    const history = { ...s.history, [docId]: { past: [...h.past, doc.lines].slice(-HISTORY_CAP), future: [] } };
    return { ...patchDoc(s, docId, { lines }), history };
  });
}

export function undo(docId: string) {
  setState((s) => {
    const h = s.history[docId];
    const doc = s.docs.find((d) => d.id === docId);
    if (!h?.past.length || !doc) return s;
    const prev = h.past[h.past.length - 1];
    return { ...patchDoc(s, docId, { lines: prev }), history: { ...s.history, [docId]: { past: h.past.slice(0, -1), future: [doc.lines, ...h.future] } } };
  });
}

export function redo(docId: string) {
  setState((s) => {
    const h = s.history[docId];
    const doc = s.docs.find((d) => d.id === docId);
    if (!h?.future.length || !doc) return s;
    const [next, ...rest] = h.future;
    return { ...patchDoc(s, docId, { lines: next }), history: { ...s.history, [docId]: { past: [...h.past, doc.lines].slice(-HISTORY_CAP), future: rest } } };
  });
}

export function createDoc(): string {
  const d = blankDoc();
  setState((s) => ({ ...s, docs: [d, ...s.docs], currentId: d.id }));
  return d.id;
}

export function selectDoc(id: string) {
  setState((s) => (s.currentId === id ? s : { ...s, currentId: id }));
}

export function renameDoc(id: string, name: string) {
  setState((s) => patchDoc(s, id, { name: name.trim() || defaultDocName() }));
}

export function setContext(id: string, context: string) {
  setState((s) => patchDoc(s, id, { context }));
}

export function deleteDoc(id: string) {
  setState((s) => {
    let docs = s.docs.filter((d) => d.id !== id);
    if (!docs.length) docs = [blankDoc()];
    const { [id]: _, ...history } = s.history;
    return { docs, currentId: s.currentId === id ? docs[0].id : s.currentId, history, tombstones: { ...s.tombstones, [id]: Date.now() } };
  });
}

/** Remember a verdict on the line itself (not an undoable edit). */
export function markVerdict(docId: string, lineId: string, verdict: "right" | "wrong") {
  setState((s) => ({
    ...s,
    docs: s.docs.map((d) => (d.id === docId ? { ...d, updatedAt: Date.now(), lines: d.lines.map((l) => (l.id === lineId ? { ...l, verdict } : l)) } : d)),
  }));
}

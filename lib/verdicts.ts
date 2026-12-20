"use client";
import { newId } from "./ops";

export type Verdict = {
  id: string;
  docId: string;
  lineId: string;
  latex: string;
  transcript: string;
  model: string;
  right: boolean;
  reason: string;
  /** Time from the line appearing to the student's decision. */
  decisionMs: number;
  createdAt: number;
};

const KEY = "mathtex:v2:verdicts";

/** Verdicts not yet stored on the server. */
export function pendingVerdicts(): Verdict[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function setPendingVerdicts(v: Verdict[]) {
  localStorage.setItem(KEY, JSON.stringify(v));
}

const listeners = new Set<() => void>();
export function onVerdict(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function recordVerdict(v: Omit<Verdict, "id" | "createdAt">) {
  setPendingVerdicts([...pendingVerdicts(), { ...v, id: newId(), createdAt: Date.now() }]);
  listeners.forEach((l) => l());
}

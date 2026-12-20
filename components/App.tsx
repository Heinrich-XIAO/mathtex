"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { commitLines, currentDoc, markVerdict, redo, undo, useStore } from "@/lib/store";
import type { Line } from "@/lib/types";
import { recordVerdict } from "@/lib/verdicts";
import { ContextDialog } from "./ContextDialog";
import { InstallHint } from "./InstallHint";
import { startSync } from "@/lib/sync";
import { useDictation } from "@/lib/useDictation";
import { Drawer } from "./Drawer";
import { SyncFooter } from "./SyncFooter";
import { Island } from "./Island";
import { LineItem } from "./LineItem";
import { BookIcon, CopyIcon, ImageIcon, MenuIcon, RedoIcon, UndoIcon } from "./icons";

const SEEN_CONTEXT = "mathtex:v2:seen-context";

export function docLatex(lines: { latex: string }[]) {
  return lines.map((l) => `\\[ ${l.latex} \\]`).join("\n\n");
}

export default function App() {
  const doc = useStore(currentDoc);
  const canUndo = useStore((s) => (s.history[s.currentId]?.past.length ?? 0) > 0);
  const canRedo = useStore((s) => (s.history[s.currentId]?.future.length ?? 0) > 0);
  const d = useDictation();
  const [drawer, setDrawer] = useState(false);
  const [touch, setTouch] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [firstRun, setFirstRun] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const listEnd = useRef<HTMLDivElement>(null);
  const docRef = useRef(doc);
  docRef.current = doc;

  useEffect(() => {
    setTouch(matchMedia("(pointer: coarse)").matches);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    startSync();
  }, []);

  // Offer the background-material dialog once, on the very first visit.
  useEffect(() => {
    if (localStorage.getItem(SEEN_CONTEXT)) return;
    localStorage.setItem(SEEN_CONTEXT, "1");
    setFirstRun(true);
    setContextOpen(true);
  }, []);

  const freshRef = useRef(d.fresh);
  freshRef.current = d.fresh;
  const onVerdict = useCallback((line: Line, right: boolean, reason: string) => {
    const f = freshRef.current[line.id];
    if (!f) return;
    const docId = docRef.current.id;
    recordVerdict({ docId, lineId: line.id, latex: line.latex, transcript: line.transcript, model: f.model, right, reason, decisionMs: Date.now() - f.shownAt });
    markVerdict(docId, line.id, right ? "right" : "wrong");
    d.setFresh(({ [line.id]: _, ...rest }) => rest);
  }, [d.setFresh]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard: hold space to talk, Ctrl/Cmd+Z / Ctrl+Y (or Shift+Ctrl+Z) for undo/redo.
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || !!t.closest("dialog[open]"));
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e) || document.querySelector("dialog[open]")) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) d.start(0);
      } else if (e.key === "Escape") d.cancel();
      else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // Quick verdict on the newest line still waiting for one.
        const ids = Object.keys(freshRef.current);
        const last = docRef.current.lines.filter((l) => ids.includes(l.id) && !l.verdict).at(-1);
        if (!last) return;
        e.preventDefault();
        document.querySelector<HTMLButtonElement>(`[data-line-id="${last.id}"] .verdict-${e.key === "ArrowRight" ? "right" : "wrong"}`)?.click();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        (e.shiftKey ? redo : undo)(docRef.current.id);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo(docRef.current.id);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") void d.stop();
    };
    const blur = () => void d.stop();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [d.start, d.stop, d.cancel]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the newest line in view as lines arrive.
  const count = doc.lines.length;
  useEffect(() => {
    listEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [count, d.phase]);

  const deleteLine = useCallback((id: string) => commitLines(docRef.current.id, (ls) => ls.filter((l) => l.id !== id)), []);
  const micUp = useCallback(() => void d.stop(), [d.stop]); // eslint-disable-line react-hooks/exhaustive-deps

  const copyAll = async () => {
    await navigator.clipboard.writeText(docLatex(doc.lines));
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 1200);
  };

  const exportImage = async () => {
    if (!listRef.current) return;
    const { toPng } = await import("html-to-image");
    const bg = getComputedStyle(document.body).backgroundColor;
    const url = await toPng(listRef.current, {
      backgroundColor: bg,
      pixelRatio: 2,
      style: { padding: "24px" },
      filter: (n) => !(n instanceof HTMLElement && (n.classList.contains("line-meta") || n.classList.contains("math-probes") || n.classList.contains("why"))),
    });
    const a = document.createElement("a");
    a.href = url;
    a.download = `${doc.name.replace(/[^\w-]+/g, "-")}.png`;
    a.click();
  };

  const showPending = d.phase !== "idle" && d.target === 0;

  return (
    <>
      <div className="corner corner-left">
        <button className="icon-btn" aria-label="Documents" title="Documents" onClick={() => setDrawer(true)}><MenuIcon /></button>
      </div>
      <div className="corner corner-right">
        <button className="icon-btn" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={() => undo(doc.id)}><UndoIcon /></button>
        <button className="icon-btn" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!canRedo} onClick={() => redo(doc.id)}><RedoIcon /></button>
        <button className="icon-btn" aria-label="Copy all LaTeX" title="Copy all LaTeX" disabled={!count} onClick={copyAll}>
          {copiedAll ? <span className="copied">Copied</span> : <CopyIcon />}
        </button>
        <button className="icon-btn" aria-label="Export as image" title="Export as image" disabled={!count} onClick={exportImage}><ImageIcon /></button>
        <button className={`icon-btn ${doc.context ? "has-context" : ""}`} aria-label="Background material" title="Background material for this document" onClick={() => { setFirstRun(false); setContextOpen(true); }}><BookIcon /></button>
      </div>

      <main className="page">
        {count === 0 && !showPending && (
          <div className="empty">
            <p>{touch ? "Hold the button below" : "Hold space"} and say some math.</p>
            <p className="muted">“dy dx equals x squared times x cubed”</p>
          </div>
        )}
        <ol className="lines" ref={listRef}>
          {doc.lines.map((line, i) => (
            <LineItem key={line.id} line={line} index={i} targeted={d.phase !== "idle" && d.target === i + 1} askVerdict={!!d.fresh[line.id] && !line.verdict} onVerdict={onVerdict} onMicDown={d.start} onMicUp={micUp} onDelete={deleteLine} />
          ))}
          {showPending && (
            <li className="line pending" aria-live="polite">
              <div className="pending-bar" />
              <div className="line-meta"><span className="transcript">{d.live || (d.phase === "recording" ? "listening…" : "writing…")}</span></div>
            </li>
          )}
        </ol>
        <div ref={listEnd} className="list-end" />
      </main>

      <Island
        phase={d.phase}
        live={d.live}
        level={d.level}
        target={d.target}
        touch={touch}
        banner={d.banner}
        onDismissBanner={() => d.setBanner(null)}
        onDown={() => d.start(0)}
        onUp={() => void d.stop()}
      />
      <Drawer open={drawer} onClose={() => setDrawer(false)} footer={<SyncFooter />} />
      <ContextDialog open={contextOpen} doc={doc} firstRun={firstRun} onClose={() => setContextOpen(false)} />
      <InstallHint />
    </>
  );
}

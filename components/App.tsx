"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { commitLines, currentDoc, redo, undo, useStore } from "@/lib/store";
import { useDictation } from "@/lib/useDictation";
import { Drawer } from "./Drawer";
import { Island } from "./Island";
import { LineItem } from "./LineItem";
import { CopyIcon, MenuIcon, RedoIcon, UndoIcon } from "./icons";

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
  const listEnd = useRef<HTMLDivElement>(null);
  const docRef = useRef(doc);
  docRef.current = doc;

  useEffect(() => setTouch(matchMedia("(pointer: coarse)").matches), []);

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
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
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
      </div>

      <main className="page">
        {count === 0 && !showPending && (
          <div className="empty">
            <p>{touch ? "Hold the button below" : "Hold space"} and say some math.</p>
            <p className="muted">“dy dx equals x squared times x cubed”</p>
          </div>
        )}
        <ol className="lines">
          {doc.lines.map((line, i) => (
            <LineItem key={line.id} line={line} index={i} targeted={d.phase !== "idle" && d.target === i + 1} onMicDown={d.start} onMicUp={micUp} onDelete={deleteLine} />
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
      <Drawer open={drawer} onClose={() => setDrawer(false)} />
    </>
  );
}

"use client";
import { useEffect, useState } from "react";
import { setContext } from "@/lib/store";
import type { Doc } from "@/lib/types";
import { Modal } from "./Modal";

const MAX = 12000;

/** Background material for one document, used only to predict notation. */
export function ContextDialog({ open, doc, firstRun, onClose }: { open: boolean; doc: Doc; firstRun: boolean; onClose: () => void }) {
  const [text, setText] = useState(doc.context);
  useEffect(() => {
    if (open) setText(doc.context);
  }, [open, doc.id, doc.context]);

  const loadFile = async (f: File | undefined) => {
    if (!f) return;
    const body = await f.text();
    setText((t) => (t ? `${t}\n\n${body}` : body).slice(0, MAX));
  };

  return (
    <Modal open={open} onClose={onClose} label="Background for this document">
      <h2>{firstRun ? "Working from a problem set?" : "Background for this document"}</h2>
      <p className="muted">
        Paste the problem set or your notes. MathTex uses them only to guess notation (which letters and symbols you use); it never writes anything you didn’t say.
        {firstRun && " Optional — you can add it later from the book icon."}
      </p>
      <textarea
        className="textarea"
        value={text}
        maxLength={MAX}
        placeholder="e.g. Problem 3: Let f(x) = e^{-λx}. Show that ∫₀^∞ f(x) dx = 1/λ…"
        onChange={(e) => setText(e.target.value)}
      />
      <div className="modal-actions spread">
        <label className="btn file-btn">
          Load file…
          <input type="file" accept=".txt,.md,.tex,.csv,text/*" hidden onChange={(e) => loadFile(e.target.files?.[0])} />
        </label>
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={onClose}>{firstRun ? "Skip" : "Cancel"}</button>
        <button className="btn btn-primary" onClick={() => { setContext(doc.id, text.trim()); onClose(); }}>Save</button>
      </div>
    </Modal>
  );
}

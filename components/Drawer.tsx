"use client";
import { useState } from "react";
import { createDoc, deleteDoc, renameDoc, selectDoc, useStore } from "@/lib/store";
import { ConfirmDialog, Modal } from "./Modal";
import { PencilIcon, PlusIcon, TrashIcon } from "./icons";

export function Drawer({ open, onClose, footer }: { open: boolean; onClose: () => void; footer?: React.ReactNode }) {
  const docs = useStore((s) => s.docs);
  const currentId = useStore((s) => s.currentId);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const sorted = [...docs].sort((a, b) => b.updatedAt - a.updatedAt);

  return (
    <>
      <div className={`drawer-scrim ${open ? "open" : ""}`} onClick={onClose} />
      <nav className={`drawer ${open ? "open" : ""}`} aria-label="Documents" aria-hidden={!open} inert={!open}>
        <button className="drawer-new" onClick={() => { createDoc(); onClose(); }}>
          <PlusIcon /> New document
        </button>
        <ul className="drawer-list">
          {sorted.map((d) => (
            <li key={d.id} className={d.id === currentId ? "current" : ""}>
              <button className="drawer-doc" onClick={() => { selectDoc(d.id); onClose(); }}>
                <span className="drawer-name">{d.name}</span>
                <span className="drawer-meta">{d.lines.length} {d.lines.length === 1 ? "line" : "lines"}</span>
              </button>
              <button className="icon-btn" aria-label={`Rename ${d.name}`} onClick={() => setRenaming({ id: d.id, name: d.name })}><PencilIcon width={15} height={15} /></button>
              <button className="icon-btn" aria-label={`Delete ${d.name}`} onClick={() => setDeleting({ id: d.id, name: d.name })}><TrashIcon width={15} height={15} /></button>
            </li>
          ))}
        </ul>
        {footer && <div className="drawer-footer">{footer}</div>}
      </nav>

      <Modal open={!!renaming} onClose={() => setRenaming(null)} label="Rename document">
        <form onSubmit={(e) => { e.preventDefault(); if (renaming) renameDoc(renaming.id, renaming.name); setRenaming(null); }}>
          <h2>Rename</h2>
          <input className="input" autoFocus value={renaming?.name ?? ""} onChange={(e) => setRenaming((r) => (r ? { ...r, name: e.target.value } : r))} onFocus={(e) => e.target.select()} />
          <div className="modal-actions">
            <button type="button" className="btn" onClick={() => setRenaming(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="Delete document?"
        body={<>“{deleting?.name}” and all its lines will be deleted. This can’t be undone.</>}
        confirm="Delete"
        danger
        onConfirm={() => deleting && deleteDoc(deleting.id)}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

"use client";
import { useEffect, useRef, type ReactNode } from "react";

/** A real modal dialog (native <dialog>): focus trap, Escape to close, backdrop. */
export function Modal({ open, onClose, children, label }: { open: boolean; onClose: () => void; children: ReactNode; label: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-label={label}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && <div className="modal-body">{children}</div>}
    </dialog>
  );
}

export function ConfirmDialog(props: { open: boolean; title: string; body: ReactNode; confirm: string; danger?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal open={props.open} onClose={props.onClose} label={props.title}>
      <h2>{props.title}</h2>
      <p className="muted">{props.body}</p>
      <div className="modal-actions">
        <button className="btn" onClick={props.onClose} autoFocus>Cancel</button>
        <button className={props.danger ? "btn btn-danger" : "btn btn-primary"} onClick={() => { props.onConfirm(); props.onClose(); }}>{props.confirm}</button>
      </div>
    </Modal>
  );
}

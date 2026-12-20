"use client";
import { memo, useEffect, useRef, useState } from "react";
import type { Line } from "@/lib/types";
import { MathView } from "./MathView";
import { CheckIcon, CopyIcon, MicIcon, TrashIcon, XIcon } from "./icons";

const SWIPE_PX = 90;

export const LineItem = memo(function LineItem(props: {
  line: Line;
  index: number;
  targeted: boolean;
  /** Present while this line awaits a right/wrong verdict. */
  askVerdict: boolean;
  onVerdict: (line: Line, right: boolean, reason: string) => void;
  onMicDown: (lineNumber: number) => void;
  onMicUp: () => void;
  onDelete: (id: string) => void;
}) {
  const { line } = props;
  const [copied, setCopied] = useState(false);
  const [dx, setDx] = useState(0);
  const [why, setWhy] = useState<string | null>(null);
  const sent = useRef(false);
  useEffect(() => {
    if (props.askVerdict) sent.current = false;
  }, [props.askVerdict]);
  const drag = useRef<{ x: number; y: number; id: number; locked: boolean | null } | null>(null);

  const copy = async () => {
    await navigator.clipboard.writeText(line.latex);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  const finish = (right: boolean, reason: string) => {
    if (sent.current) return;
    sent.current = true;
    setWhy(null);
    props.onVerdict(line, right, reason);
  };
  const judge = (right: boolean) => {
    if (right) finish(true, "");
    else setWhy("");
  };

  // Tinder-style swipe on touch: right = correct, left = wrong.
  const swipe = props.askVerdict && why === null;
  const onPointerDown = (e: React.PointerEvent) => {
    if (!swipe || e.pointerType === "mouse" || (e.target as HTMLElement).closest("button")) return;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, locked: null };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const mx = e.clientX - d.x;
    const my = e.clientY - d.y;
    if (d.locked === null && Math.hypot(mx, my) > 8) d.locked = Math.abs(mx) > Math.abs(my) * 1.3;
    if (d.locked) setDx(mx);
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.locked) return setDx(0);
    if (dx > SWIPE_PX) judge(true);
    else if (dx < -SWIPE_PX) judge(false);
    setDx(0);
  };

  return (
    <li
      className={`line ${line.uncertain ? "uncertain" : ""} ${props.targeted ? "targeted" : ""} ${swipe ? "swipeable" : ""}`}
      data-line={props.index + 1}
      data-line-id={line.id}
      style={dx ? { transform: `translateX(${dx}px) rotate(${dx / 60}deg)`, background: dx > 0 ? "var(--right-bg)" : "var(--wrong-bg)" } : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <MathView latex={line.latex} />
      <div className="line-meta">
        <span className="transcript">
          {line.transcript}
          {line.uncertain && line.note && <span className="note"> · {line.note}</span>}
        </span>
        {swipe && (
          <span className="verdict" aria-label="Was this right?">
            <button className="icon-btn verdict-wrong" aria-label="Mark wrong" title="Wrong (←)" onClick={() => judge(false)}><XIcon width={15} height={15} /></button>
            <button className="icon-btn verdict-right" aria-label="Mark right" title="Right (→)" onClick={() => judge(true)}><CheckIcon width={15} height={15} /></button>
          </span>
        )}
        <span className="line-actions">
          <button
            className="icon-btn"
            aria-label={`Hold to talk about line ${props.index + 1}`}
            title="Hold to change this line by voice"
            onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); (e.target as HTMLElement).setPointerCapture?.(e.pointerId); props.onMicDown(props.index + 1); }}
            onPointerUp={props.onMicUp}
            onPointerCancel={props.onMicUp}
            onContextMenu={(e) => e.preventDefault()}
          >
            <MicIcon width={15} height={15} />
          </button>
          <button className="icon-btn" aria-label="Copy LaTeX" title="Copy LaTeX" onClick={copy}>
            {copied ? <span className="copied">Copied</span> : <CopyIcon width={15} height={15} />}
          </button>
          <button className="icon-btn" aria-label="Delete line" title="Delete line" onClick={() => props.onDelete(line.id)}>
            <TrashIcon width={15} height={15} />
          </button>
        </span>
      </div>
      {why !== null && (
        <form
          className="why"
          onSubmit={(e) => { e.preventDefault(); finish(false, why.trim()); }}
        >
          <input
            className="input"
            autoFocus
            placeholder="What was wrong? (optional, Enter to send)"
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); finish(false, ""); } }}
            onBlur={() => finish(false, why.trim())}
          />
        </form>
      )}
    </li>
  );
});

"use client";
import { memo, useState } from "react";
import type { Line } from "@/lib/types";
import { MathView } from "./MathView";
import { CopyIcon, MicIcon, TrashIcon } from "./icons";

export const LineItem = memo(function LineItem(props: {
  line: Line;
  index: number;
  targeted: boolean;
  onMicDown: (lineNumber: number) => void;
  onMicUp: () => void;
  onDelete: (id: string) => void;
}) {
  const { line } = props;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(line.latex);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  return (
    <li className={`line ${line.uncertain ? "uncertain" : ""} ${props.targeted ? "targeted" : ""}`} data-line={props.index + 1}>
      <MathView latex={line.latex} />
      <div className="line-meta">
        <span className="transcript">
          {line.transcript}
          {line.uncertain && line.note && <span className="note"> · {line.note}</span>}
        </span>
        <span className="line-actions">
          <button
            className="icon-btn"
            aria-label={`Hold to talk about line ${props.index + 1}`}
            title="Hold to change this line by voice"
            onPointerDown={(e) => { e.preventDefault(); (e.target as HTMLElement).setPointerCapture?.(e.pointerId); props.onMicDown(props.index + 1); }}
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
    </li>
  );
});

"use client";
import { useEffect } from "react";
import type { Banner, Phase } from "@/lib/useDictation";
import { MicIcon } from "./icons";

const BANNER_MS = 5000;

export function Island(props: {
  phase: Phase;
  live: string;
  level: number;
  target: number;
  touch: boolean;
  banner: Banner | null;
  onDismissBanner: () => void;
  onDown: () => void;
  onUp: () => void;
}) {
  const { banner, onDismissBanner } = props;
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(onDismissBanner, banner.action ? BANNER_MS * 2 : BANNER_MS);
    return () => clearTimeout(t);
  }, [banner, onDismissBanner]);

  const tail = props.live.length > 70 ? `…${props.live.slice(-70)}` : props.live;
  const label =
    props.phase === "recording" ? tail || (props.target ? `Listening for line ${props.target}…` : "Listening…")
    : props.phase === "working" ? tail || "Writing…"
    : props.touch ? "Hold to talk" : "Hold space to talk";

  return (
    <div className="island-wrap">
      {banner && (
        <div className="banner" role="status" key={banner.id}>
          <span>{banner.text}</span>
          {banner.action && (
            <button className="banner-action" onClick={() => { banner.action!.run(); onDismissBanner(); }}>{banner.action.label}</button>
          )}
        </div>
      )}
      <button
        className={`island ${props.phase}`}
        aria-label="Hold to talk"
        onPointerDown={(e) => { e.preventDefault(); (e.target as HTMLElement).setPointerCapture?.(e.pointerId); props.onDown(); }}
        onPointerUp={props.onUp}
        onPointerCancel={props.onUp}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => e.key === " " && e.preventDefault()}
      >
        <span className="island-icon">
          {props.phase === "recording" ? <Meter level={props.level} /> : props.phase === "working" ? <span className="spinner" /> : <MicIcon width={16} height={16} />}
        </span>
        <span className="island-text">{label}</span>
      </button>
    </div>
  );
}

function Meter({ level }: { level: number }) {
  const bars = [0.6, 1, 0.75];
  return (
    <span className="meter" aria-hidden>
      {bars.map((b, i) => (<span key={i} style={{ transform: `scaleY(${0.25 + Math.min(1, level * 1.6) * b * 0.75})` }} />))}
    </span>
  );
}

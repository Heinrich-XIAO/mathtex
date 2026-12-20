"use client";
import { useEffect, useState } from "react";

const KEY = "mathtex:v2:install-hint";

/** iOS Safari has no install prompt, so explain Add to Home Screen once. */
export function InstallHint() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
    if (ios && !standalone && !localStorage.getItem(KEY)) setShow(true);
  }, []);
  if (!show) return null;
  const close = () => {
    localStorage.setItem(KEY, "1");
    setShow(false);
  };
  return (
    <div className="install-hint" role="note">
      <span>
        Install MathTex: tap <ShareGlyph /> then <b>Add to Home Screen</b>.
      </span>
      <button className="icon-btn" aria-label="Dismiss" onClick={close}>✕</button>
    </div>
  );
}

function ShareGlyph() {
  return (
    <svg width="14" height="16" viewBox="0 0 14 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-label="Share" style={{ verticalAlign: "-2px" }}>
      <path d="M7 1v11M3.5 4.5 7 1l3.5 3.5M4 8H1.5v9h11V8H10" />
    </svg>
  );
}

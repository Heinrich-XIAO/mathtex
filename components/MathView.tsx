"use client";
import katex from "katex";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { splitAtRelations } from "@/lib/segments";

const render = (tex: string) =>
  katex.renderToString(`\\displaystyle ${tex}`, { throwOnError: false, strict: "ignore", trust: false, output: "htmlAndMathml" });

/** Smallest scale we shrink a whole line to before wrapping it instead. */
const MIN_SHRINK = 0.72;
/** Smallest scale a single wrapped chunk may shrink to before it scrolls. */
const MIN_CHUNK = 0.5;

/**
 * Big rendered math that fits its column: as-is if it fits, else shrunk a bit,
 * else wrapped at top-level relations (the left side always stays with its
 * first relation, so "x =" is never stranded), shrinking any chunk still too wide.
 */
export function MathView({ latex }: { latex: string }) {
  const box = useRef<HTMLDivElement>(null);
  const whole = useMemo(() => render(latex), [latex]);
  const chunks = useMemo(() => splitAtRelations(latex).map((c, i) => render(i > 0 ? `{}${c}` : c)), [latex]);
  const [fit, setFit] = useState<{ mode: "whole" | "wrap"; scale: number }>({ mode: "whole", scale: 1 });

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const avail = el.clientWidth;
      if (!avail) return;
      const probe = el.querySelector<HTMLElement>("[data-probe=whole]");
      const natural = probe?.scrollWidth ?? 0;
      if (natural <= avail) return setFit({ mode: "whole", scale: 1 });
      const ratio = avail / natural;
      if (ratio >= MIN_SHRINK || chunks.length < 2) return setFit({ mode: "whole", scale: Math.max(ratio, chunks.length < 2 ? MIN_CHUNK : MIN_SHRINK) });
      const widest = Math.max(...[...el.querySelectorAll<HTMLElement>("[data-probe=chunk]")].map((c) => c.scrollWidth));
      setFit({ mode: "wrap", scale: Math.max(MIN_CHUNK, Math.min(1, avail / widest)) });
    };
    measure();
    // Re-fit when the column resizes or when KaTeX fonts arrive and change the math's natural width.
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.querySelectorAll("[data-probe]").forEach((p) => ro.observe(p));
    document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, [whole, chunks]);

  return (
    <div className="math" ref={box}>
      {/* Probes render at natural size, invisible, so the fit can be measured. */}
      <div className="math-probes" aria-hidden>
        <span data-probe="whole" dangerouslySetInnerHTML={{ __html: whole }} />
        {chunks.map((c, i) => (<span key={i} data-probe="chunk" dangerouslySetInnerHTML={{ __html: c }} />))}
      </div>
      <div className="math-shown" style={{ fontSize: `${fit.scale}em` }}>
        {fit.mode === "whole" ? (
          <span dangerouslySetInnerHTML={{ __html: whole }} />
        ) : (
          <span className="math-wrap">
            {chunks.map((c, i) => (<span key={i} className="math-chunk" dangerouslySetInnerHTML={{ __html: c }} />))}
          </span>
        )}
      </div>
    </div>
  );
}

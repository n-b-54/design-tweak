"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Scales its first child (a fixed-size stage) to the frame's width through `--scale`. */
export function ScaleFrame({ label, children }: { label: string; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = frame.current;
    const stage = el?.firstElementChild as HTMLElement | null;
    if (!el || !stage) return;
    const observer = new ResizeObserver(([entry]) => {
      el.style.setProperty("--scale", String(entry.contentRect.width / stage.offsetWidth));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={frame} className="showcase__frame" role="img" aria-label={label}>
      {children}
    </div>
  );
}

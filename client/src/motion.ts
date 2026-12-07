/** Small animation helpers. Everything here is skipped when the system asks for reduced motion. */
import { useEffect, useRef, useState } from "react";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/** A number that counts from its last value to `target` (ease-out) instead of jumping. */
export function useCountUp(target: number, ms = 600): number {
  const [shown, setShown] = useState(target);
  const shownRef = useRef(target);

  useEffect(() => {
    const from = shownRef.current;
    if (from === target) return;
    if (prefersReducedMotion()) {
      shownRef.current = target;
      setShown(target);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const value = from + (target - from) * (1 - (1 - k) ** 3);
      shownRef.current = value;
      setShown(value);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, ms]);

  return shown;
}

/**
 * Which way the month just moved ("next" or "prev"), for sliding its label in from that side.
 * Kept until the month changes again, so re-renders while data loads don't cut the slide short.
 */
export function useMonthDirection(month: string): "next" | "prev" | "" {
  const last = useRef(month);
  const dir = useRef<"next" | "prev" | "">("");
  if (last.current !== month) {
    dir.current = month > last.current ? "next" : "prev";
    last.current = month;
  }
  return dir.current;
}

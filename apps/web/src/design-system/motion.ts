// DESIGN-SYSTEM.md v2 §6: numbers count up once, on first load, over 600 ms; under prefers-reduced-motion, or where the
// browser cannot say, the final number shows at once. `rise(i)` staggers a card's fade-and-rise by 40 ms per position.
import { useEffect, useRef, useState, type CSSProperties } from "react";

const COUNT_MS = 600;

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useCountUp(value: number | null): number | null {
  const counted = useRef(false);
  const animate = value !== null && !counted.current && value > 0 && !prefersReducedMotion();
  const [shown, setShown] = useState<number | null>(animate ? 0 : value);

  useEffect(() => {
    if (value === null) return setShown(null);
    if (counted.current || value <= 0 || prefersReducedMotion()) {
      counted.current = true;
      return setShown(value);
    }
    counted.current = true;
    const started = performance.now();
    let frame = 0;
    const step = (now: number): void => {
      const progress = Math.min(1, (now - started) / COUNT_MS);
      setShown(Math.round(value * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return shown;
}

export const rise = (index: number): { className: string; style: CSSProperties } => ({
  className: "motion-rise",
  style: { "--stagger": index } as CSSProperties,
});

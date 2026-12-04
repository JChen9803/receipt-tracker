import { useEffect, useRef, useSyncExternalStore } from "react";

/** Seasonal effects (December snow) can be switched off in Settings. Stored per browser. */
const STORAGE_KEY = "seasonal-effects";
const CHANGE_EVENT = "seasonal-effects-change";

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange); // another tab changed it
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

const readSetting = () => localStorage.getItem(STORAGE_KEY) !== "off";

export function useSeasonalEffects(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, readSetting);
  const set = (value: boolean) => {
    localStorage.setItem(STORAGE_KEY, value ? "on" : "off");
    window.dispatchEvent(new Event(CHANGE_EVENT));
  };
  return [on, set];
}

export const isSnowSeason = (date = new Date()) => date.getMonth() === 11;

const SNOW_STARTED_KEY = "snow-started";
const MAX_DEPTH = 4;
const DEPTH_STEP_MS = 20_000;

interface Flake { x: number; y: number; r: number; speed: number; sway: number; phase: number }

/** Snow in December: flakes drift down over the page and slowly pile up on cards and buttons
 * (the piles are CSS, switched on by the "snowy" class on <html>). Falling snow is left out
 * when the system asks for reduced motion; the piles then appear without animating. */
export function Snow() {
  const [enabled] = useSeasonalEffects();
  const active = enabled && isSnowSeason();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // The piles grow in steps (data-snow="1" to "4") over the first minute or so of this browser
  // session. Steps rather than one long CSS animation, so a card that mounts later (after
  // changing pages) shows the current depth instead of starting from nothing.
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    const started = Number(sessionStorage.getItem(SNOW_STARTED_KEY)) || Date.now();
    sessionStorage.setItem(SNOW_STARTED_KEY, String(started));
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const update = () => {
      const depth = reduced ? MAX_DEPTH : Math.min(MAX_DEPTH, 1 + Math.floor((Date.now() - started) / DEPTH_STEP_MS));
      root.dataset.snow = String(depth);
      return depth;
    };
    root.classList.add("snowy");
    update();
    const timer = window.setInterval(() => {
      if (update() >= MAX_DEPTH) window.clearInterval(timer);
    }, 1000);
    return () => {
      window.clearInterval(timer);
      root.classList.remove("snowy");
      delete root.dataset.snow;
    };
  }, [active]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!active || !canvas || !ctx || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let flakes: Flake[] = [];
    let width = 0, height = 0, color = "";
    const newFlake = (y: number): Flake => {
      const r = 1 + Math.random() * 2.2;
      return {
        x: Math.random() * width,
        y,
        r,
        speed: 18 + Math.random() * 32 + r * 6, // px per second; bigger flakes look closer, so they fall a bit faster
        sway: 8 + Math.random() * 18,
        phase: Math.random() * Math.PI * 2,
      };
    };
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(90, (width * height) / 16000));
      flakes = Array.from({ length: count }, (_, i) => flakes[i] ?? newFlake(Math.random() * height));
      color = getComputedStyle(canvas).color;
    };
    resize();

    const scheme = matchMedia("(prefers-color-scheme: dark)");
    const recolor = () => (color = getComputedStyle(canvas).color);
    scheme.addEventListener("change", recolor);
    window.addEventListener("resize", resize);

    let frame = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1); // a long pause (hidden tab) shouldn't teleport flakes
      last = now;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const f of flakes) {
        f.y += f.speed * dt;
        f.phase += dt * 0.8;
        if (f.y - f.r > height) Object.assign(f, newFlake(-f.r * 2));
        const x = f.x + Math.sin(f.phase) * f.sway;
        ctx.moveTo(x + f.r, f.y);
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
      }
      ctx.fill();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      scheme.removeEventListener("change", recolor);
      ctx.clearRect(0, 0, width, height);
    };
  }, [active]);

  return active ? <canvas ref={canvasRef} className="snow" aria-hidden="true" /> : null;
}

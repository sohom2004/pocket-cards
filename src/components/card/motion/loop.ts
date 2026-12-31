/**
 * One animation loop for every moving card background on the page.
 *
 * Only the few largest visible cards move at a time (a gallery of moving cards would otherwise
 * each repaint a canvas on every frame); the rest hold the frame they are on. The loop runs at
 * 30 frames a second, slows down when drawing takes too much of a frame, and stops completely when
 * nothing moving is on screen, the tab is hidden, or the low-power tier is on.
 */
import { frameSample, isLowPower } from "@/components/perf";

export interface Runner {
  el: HTMLElement;
  /** Move on by `dt` seconds and repaint. */
  step(dt: number): void;
  /** Back to the still frame (the low-power tier switched on mid-session). */
  rest(): void;
}

interface Entry extends Runner {
  visible: boolean;
  area: number;
  /** When it was last moved on; 0 while it is held. */
  last: number;
}

export const MAX_MOVING = 3;
/** Share of a frame the drawing may take, in ms, before the rate drops. */
const BUDGET_MS = 7;
const FRAME_MS = 1000 / 30;

const entries = new Map<Element, Entry>();
let observer: IntersectionObserver | null = null;
let raf = 0;
let last = 0;
let cost = 0;

/** A card turned over shows only one of its faces. */
function facing(el: HTMLElement): boolean {
  const flip = el.closest<HTMLElement>(".c3d-flip");
  if (!flip) return true;
  return (flip.dataset.flipped === "true") === !!el.closest(".c3d-back");
}

function tick(now: number) {
  raf = 0;
  if (document.hidden) return;
  if (isLowPower()) {
    for (const e of entries.values()) e.rest();
    return;
  }
  const seen = [...entries.values()].filter((e) => e.visible);
  if (!seen.length) return;
  raf = requestAnimationFrame(tick);
  frameSample(now);
  // Heavy scenes get fewer frames instead of a janky page.
  const gap = FRAME_MS * Math.min(3, Math.max(1, cost / BUDGET_MS));
  if (now - last < gap - 4) return;
  last = now;
  const moving = seen.filter((e) => facing(e.el)).sort((a, b) => b.area - a.area).slice(0, MAX_MOVING);
  for (const e of entries.values()) if (!moving.includes(e)) e.last = 0;
  const t0 = performance.now();
  for (const e of moving) {
    // Real time, so a slow phone shows fewer frames and not slower movement. After a pause
    // (last = 0) carry on from the held frame instead of jumping ahead.
    e.step(e.last ? Math.min(0.5, (now - e.last) / 1000) : FRAME_MS / 1000);
    e.last = now;
  }
  cost += (performance.now() - t0 - cost) * 0.1;
}

const wake = () => {
  if (raf || !entries.size || document.hidden) return;
  for (const e of entries.values()) e.last = 0;
  raf = requestAnimationFrame(tick);
};

/** Start moving a background while it is on screen. Returns the function that stops it. */
export function addRunner(runner: Runner): () => void {
  if (!observer) {
    observer = new IntersectionObserver((list) => {
      for (const i of list) {
        const e = entries.get(i.target);
        if (!e) continue;
        e.visible = i.isIntersecting;
        e.area = i.intersectionRect.width * i.intersectionRect.height;
      }
      wake();
    }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
    document.addEventListener("visibilitychange", wake);
  }
  entries.set(runner.el, { ...runner, visible: false, area: 0, last: 0 });
  observer.observe(runner.el);
  return () => {
    entries.delete(runner.el);
    observer?.unobserve(runner.el);
    if (entries.size) return;
    observer?.disconnect();
    observer = null;
    document.removeEventListener("visibilitychange", wake);
    cancelAnimationFrame(raf);
    raf = 0;
    cost = 0;
  };
}

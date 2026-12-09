/**
 * Rendering tier for weak phones.
 *
 * `<html data-perf="low">` switches the chrome and the card stage to versions that are cheap
 * to paint: no backdrop blur, no blurred glows or drop shadows, looping card effects held on
 * a still frame, and the moving light on a card redrawn a few times a second instead of on
 * every frame (see the "Low-power tier" block in globals.css and Card3D). The card's 3D tilt
 * itself is a compositor transform and stays smooth.
 *
 * The tier is chosen twice:
 *  - before first paint, from what the device says about itself (PERF_BOOT_SCRIPT);
 *  - while a card is animating, from the frame rate actually achieved (frameSample).
 * It only ever applies to touch devices, so a desktop browser always gets the full look.
 */

const KEY = "pc-perf";

/** Inline script, rendered at the top of <body>: tags the document before the page paints. */
export const PERF_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,n=navigator,s=null;try{s=sessionStorage.getItem("${KEY}")}catch(e){}var touch=/Android|Mobile/.test(n.userAgent);var weak=(n.deviceMemory&&n.deviceMemory<=2)||(n.hardwareConcurrency&&n.hardwareConcurrency<=4);var calm=window.matchMedia&&matchMedia("(prefers-reduced-transparency: reduce)").matches;if(s==="low"||(touch&&(weak||calm)))d.setAttribute("data-perf","low")}catch(e){}})()`;

let low: boolean | null = null;

/** True when the cheap rendering tier is on. Safe to call every frame. */
export function isLowPower(): boolean {
  if (low === null) low = typeof document !== "undefined" && document.documentElement.getAttribute("data-perf") === "low";
  return low;
}

function setLowPower() {
  low = true;
  document.documentElement.setAttribute("data-perf", "low");
  try {
    // For this app session only: the next launch measures again.
    sessionStorage.setItem(KEY, "low");
  } catch {
    /* storage unavailable */
  }
}

/* ------------------------------ frame watchdog ------------------------------ */

const WINDOW_MS = 900; // time per verdict
const SLOW_MS = 30; // a frame slower than this is below ~33 fps
let watching: boolean | null = null;
let startedAt = 0;
let lastNow = 0;
let span = 0;
let slowSpan = 0;
let frames = 0;
let badWindows = 0;

/**
 * Feed one requestAnimationFrame timestamp from a running animation. When the device keeps
 * missing its frames (two ~1 s windows in a row spent mostly in frames slower than ~33 fps)
 * the low tier switches on for the rest of the session. One-way: it never switches back
 * mid-session, so the look cannot flicker between tiers.
 */
export function frameSample(now: number): void {
  if (watching === null) watching = typeof window !== "undefined" && window.matchMedia("(hover: none), (pointer: coarse)").matches && !isLowPower();
  if (!watching || now === lastNow) return;
  const dt = now - lastNow;
  lastNow = now;
  if (!startedAt) startedAt = now;
  // Ignore the first moments (page still loading) and real gaps (tab hidden, loop asleep).
  if (now - startedAt < 1500 || dt > 1200 || dt <= 0) return;
  span += dt;
  frames++;
  if (dt > SLOW_MS) slowSpan += dt;
  if (span < WINDOW_MS || frames < 3) return;
  badWindows = slowSpan / span > 0.6 ? badWindows + 1 : 0;
  span = slowSpan = frames = 0;
  if (badWindows >= 2) {
    watching = false;
    setLowPower();
  }
}

/**
 * Also judge the frame rate while a finger is on the screen (holder swipes, scrolling under
 * the glass tab bar), where no card animation loop is running. Returns a cleanup function.
 */
export function watchTouches(): () => void {
  if (typeof window === "undefined" || isLowPower() || !window.matchMedia("(hover: none), (pointer: coarse)").matches) return () => {};
  let raf = 0;
  let until = 0;
  const loop = (now: number) => {
    frameSample(now);
    raf = watching && performance.now() < until ? requestAnimationFrame(loop) : 0;
  };
  const start = () => {
    until = performance.now() + 4000;
    if (!raf && watching !== false) raf = requestAnimationFrame(loop);
  };
  const end = () => {
    until = performance.now() + 400;
  };
  window.addEventListener("touchstart", start, { passive: true });
  window.addEventListener("touchend", end, { passive: true });
  window.addEventListener("touchcancel", end, { passive: true });
  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener("touchstart", start);
    window.removeEventListener("touchend", end);
    window.removeEventListener("touchcancel", end);
  };
}

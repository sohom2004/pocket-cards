/**
 * Bridge to the Android app (android/ in this repo). The app loads these same pages in a
 * WebView, adds "PocketCardsAndroid/<version>" to the user agent and exposes
 * `window.PocketCardsNative`. Everything here is a no-op in a normal browser.
 *
 * Root layout marks the document with `data-native="android"` before first paint, so CSS can
 * target the app with `html[data-native]`.
 */

interface NativeBridge {
  /** Android share sheet. */
  share(title: string, text: string, url: string): void;
  /** System print dialog for the current page. */
  print(): void;
  /** Short haptic tick: "light" | "success" | "warning". */
  haptic(kind: string): void;
  /** Start / stop the motion sensors that feed `__pcTilt`. */
  setTilt(on: boolean): void;
  /** The server can't be reached: show the app's connection screen (it reloads when back online). */
  unreachable?(): void;
}

declare global {
  interface Window {
    PocketCardsNative?: NativeBridge;
    /** Called by the app ~60 times a second while tilt is on. x, y are -1..1. */
    __pcTilt?: (x: number, y: number) => void;
  }
}

/** Captures the installed version, with the "-debug" / "-qa" suffix of test builds. */
const NATIVE_UA = /PocketCardsAndroid\/(\S+)/;

/** The app version named in a user agent, or null when it isn't the app. */
export const appVersionIn = (userAgent: string): string | null => NATIVE_UA.exec(userAgent)?.[1] ?? null;

/** Inline script for <head>: tags the document before first paint. Keep it tiny. */
export const NATIVE_BOOT_SCRIPT = `(function(){try{if(/PocketCardsAndroid\\//.test(navigator.userAgent))document.documentElement.setAttribute("data-native","android")}catch(e){}})()`;

const bridge = (): NativeBridge | null => (typeof window !== "undefined" && window.PocketCardsNative ? window.PocketCardsNative : null);

export const isNativeApp = (): boolean => bridge() !== null;

/** Share through the Android sheet. Returns false when not in the app (caller falls back). */
export function nativeShare(data: { title?: string; text?: string; url: string }): boolean {
  const b = bridge();
  if (!b) return false;
  b.share(data.title ?? "", data.text ?? "", data.url);
  return true;
}

/** Print the current page: the app's print dialog in the app, window.print() elsewhere. */
export function printPage(): void {
  const b = bridge();
  if (b) b.print();
  else window.print();
}

export function haptic(kind: "light" | "success" | "warning" = "light"): void {
  try {
    bridge()?.haptic(kind);
  } catch {
    /* older app build without haptics */
  }
}

/**
 * In the app, hand a "can't reach the server" situation to the app's own connection screen.
 * Returns false in a browser (or an older app build), where the page deals with it itself.
 */
export function reportUnreachable(): boolean {
  const b = bridge();
  if (!b?.unreachable) return false;
  b.unreachable();
  return true;
}

/* ------------------------------- device tilt ------------------------------- */

export type TiltListener = (x: number, y: number) => void;
const tiltListeners = new Set<TiltListener>();

/**
 * Follow the phone's tilt (app only). x: left/right, y: towards/away, both -1..1 and relative
 * to how the phone was being held when tracking started. The sensors run only while at least
 * one listener is subscribed. Returns an unsubscribe function, or null outside the app.
 */
export function subscribeTilt(fn: TiltListener): (() => void) | null {
  const b = bridge();
  if (!b) return null;
  if (tiltListeners.size === 0) {
    window.__pcTilt = (x, y) => {
      for (const l of tiltListeners) l(x, y);
    };
    b.setTilt(true);
  }
  tiltListeners.add(fn);
  return () => {
    tiltListeners.delete(fn);
    if (tiltListeners.size === 0) {
      bridge()?.setTilt(false);
      delete window.__pcTilt;
    }
  };
}

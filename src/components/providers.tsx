"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import type { PublicUser } from "@/lib/types";
import { api, ApiError } from "@/lib/client/api";
import { isNativeApp, reportUnreachable } from "@/lib/client/native";
import { IconCheck, IconClose } from "./icons";
import { PERF_BOOT_SCRIPT, watchTouches } from "./perf";

/* ------------------------------ Session ----------------------------- */

interface SessionValue {
  /** undefined while loading, null when signed out. */
  user: PublicUser | null | undefined;
  refresh: () => Promise<PublicUser | null>;
  setUser: (u: PublicUser | null) => void;
}
const SessionContext = createContext<SessionValue | null>(null);

export function useSession() {
  const v = useContext(SessionContext);
  if (!v) throw new Error("useSession must be used inside <Providers>");
  return v;
}

/* ------------------------------- Toasts ----------------------------- */

type ToastTone = "default" | "success" | "danger";
interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
}
const ToastContext = createContext<((message: string, tone?: ToastTone) => void) | null>(null);

export function useToast() {
  const v = useContext(ToastContext);
  if (!v) throw new Error("useToast must be used inside <Providers>");
  return v;
}

export function Providers({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null | undefined>(undefined);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const refresh = useCallback(async () => {
    try {
      const u = await api.auth.me();
      setUser(u);
      return u;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let alive = true;
    // In the app a request that never answers must not leave placeholders up forever.
    const signal = isNativeApp() && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(12_000) : undefined;
    api.auth
      .me(signal)
      .then((u) => alive && setUser(u))
      .catch((e) => {
        if (!alive) return;
        // In the app, a page drawn from cache with no server behind it is not "signed out":
        // leave the session unknown and let the app show its connection screen.
        if (e instanceof ApiError && e.code === "network" && reportUnreachable()) return;
        setUser(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => watchTouches(), []);

  // If the account changes in another tab (sign in/out/switch), this tab's data is stale:
  // re-check the session when the tab regains focus and reload on a different account.
  const userId = user === undefined ? undefined : (user?.id ?? null);
  useEffect(() => {
    if (userId === undefined) return;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      api.auth
        .me()
        .then((u) => {
          if ((u?.id ?? null) !== userId) window.location.reload();
        })
        .catch(() => {});
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [userId]);

  const toast = useCallback((message: string, tone: ToastTone = "default") => {
    const id = nextId.current++;
    setToasts((t) => [...t.slice(-2), { id, message, tone }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600);
  }, []);

  const session = useMemo(() => ({ user, refresh, setUser }), [user, refresh]);

  return (
    <MotionConfig reducedMotion="user">
      <SessionContext.Provider value={session}>
        <ToastContext.Provider value={toast}>
          {/* Weak phones: pick the cheap rendering tier before anything paints (see ./perf). */}
          <script dangerouslySetInnerHTML={{ __html: PERF_BOOT_SCRIPT }} />
          {children}
          <div className="no-print pointer-events-none fixed inset-x-0 z-[200] flex flex-col items-center gap-2 px-4" style={{ bottom: "calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 20px)" }} role="status" aria-live="polite">
            <AnimatePresence>
              {toasts.map((t) => (
                <motion.div
                  key={t.id}
                  layout
                  initial={{ opacity: 0, y: 16, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.97 }}
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className="glass-strong pointer-events-auto flex max-w-[min(92vw,440px)] items-center gap-2.5 rounded-full py-2.5 pl-3 pr-4 text-[14px] font-medium"
                >
                  <span
                    className="grid size-6 flex-none place-items-center rounded-full"
                    style={{
                      background: t.tone === "danger" ? "rgba(125,58,61,0.5)" : t.tone === "success" ? "rgba(174,187,175,0.2)" : "rgba(216,195,160,0.18)",
                      color: t.tone === "danger" ? "var(--color-oxblood-soft)" : t.tone === "success" ? "var(--color-sage)" : "var(--color-champagne)",
                    }}
                  >
                    {t.tone === "danger" ? <IconClose size={14} /> : <IconCheck size={14} />}
                  </span>
                  {t.message}
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </ToastContext.Provider>
      </SessionContext.Provider>
    </MotionConfig>
  );
}

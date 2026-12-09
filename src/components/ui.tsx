"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { AnimatePresence, motion, useDragControls } from "motion/react";
import { IconClose } from "./icons";

/* ------------------------- Segmented control ------------------------ */

export function Segmented<T extends string>({ value, onChange, options, label, className = "" }: { value: T; onChange: (v: T) => void; options: ReadonlyArray<{ value: T; label: ReactNode }>; label: string; className?: string }) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className={`segmented ${className}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={(e) => {
            onChange(o.value);
            // keep the chosen segment fully visible when the strip scrolls sideways
            e.currentTarget.scrollIntoView({ block: "nearest", inline: "center" });
          }}
          onKeyDown={(e) => {
            const i = options.findIndex((x) => x.value === value);
            if (e.key === "ArrowRight") onChange(options[(i + 1) % options.length].value);
            if (e.key === "ArrowLeft") onChange(options[(i - 1 + options.length) % options.length].value);
          }}
          tabIndex={o.value === value ? 0 : -1}
        >
          {o.value === value && <motion.span layoutId={`seg-${id}`} className="seg-thumb" transition={{ type: "spring", stiffness: 480, damping: 38 }} />}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/* ------------------------------- Switch ----------------------------- */

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className="switch" onClick={() => onChange(!checked)} />;
}

/* ------------------------------- Field ------------------------------ */

export function Field({ label, hint, children, className = "" }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint block">{hint}</span>}
    </label>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return <span className={`spinner inline-block ${className}`} role="status" aria-label="Loading" />;
}

/* -------------------------------- Sheet ----------------------------- */

/**
 * Modal sheet: slides up from the bottom on compact widths, centred dialog on regular widths.
 * Escape and the scrim dismiss it; focus moves in on open and returns on close. As a bottom
 * sheet it can also be pulled down by its grabber or title bar to dismiss.
 */
export function Sheet({ open, onClose, title, children, size = "md", footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; size?: "sm" | "md" | "lg"; footer?: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const drag = useDragControls();
  /** Pull-to-dismiss starts from the grabber / title bar only, and only when shown as a bottom sheet. */
  const startDrag = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button, a, input")) return;
    if (window.matchMedia("(min-width: 640px)").matches) return;
    drag.start(e);
  };

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
      if (e.key === "Tab" && panel.current) {
        const f = panel.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])');
        if (f.length === 0) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey, true);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const t = window.setTimeout(() => panel.current?.focus(), 30);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = overflow;
      window.clearTimeout(t);
      previous?.focus?.();
    };
  }, [open, onClose]);

  const width = size === "sm" ? "sm:max-w-[420px]" : size === "lg" ? "sm:max-w-[760px]" : "sm:max-w-[540px]";

  return (
    <AnimatePresence>
      {open && (
        <div className="no-print fixed inset-0 z-[120] flex items-end justify-center sm:items-center sm:p-6">
          <motion.div className="scrim absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} aria-hidden />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className={`glass-strong relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[28px] outline-none sm:rounded-[28px] ${width}`}
            initial={{ y: 60, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 40, opacity: 0, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 380, damping: 36 }}
            drag="y"
            dragControls={drag}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.7 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 700) onClose();
            }}
          >
            <div className="flex-none pb-0.5 pt-2.5 sm:hidden" style={{ touchAction: "none" }} onPointerDown={startDrag} aria-hidden>
              <div className="mx-auto h-1 w-9 rounded-full bg-white/20" />
            </div>
            <div className="flex flex-none items-center justify-between gap-4 px-5 pb-2 pt-3 max-sm:touch-none sm:px-6 sm:pt-5" onPointerDown={startDrag}>
              <h2 id={titleId} className="text-[19px] font-semibold">{title}</h2>
              <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="Close">
                <IconClose size={16} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-2 sm:px-6 sm:pb-6">{children}</div>
            {footer && <div className="flex flex-none flex-wrap justify-end gap-2.5 border-t border-white/10 px-5 py-4 sm:px-6" style={{ paddingBottom: "calc(16px + env(safe-area-inset-bottom))" }}>{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/** Confirmation for destructive actions: always offers Cancel. */
export function ConfirmSheet({ open, onClose, onConfirm, title, body, confirmLabel, busy }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; body: ReactNode; confirmLabel: string; busy?: boolean }) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={busy}>{busy ? <Spinner /> : null}{confirmLabel}</button>
        </>
      }
    >
      <p className="text-2 text-[15px] leading-relaxed">{body}</p>
    </Sheet>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow?: string; title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 sm:mb-9">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h1 className="text-[30px] font-semibold leading-[1.08] sm:text-[38px]">{title}</h1>
        {subtitle && <p className="text-2 mt-2 max-w-[60ch] text-[15.5px] leading-relaxed">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </header>
  );
}

export function EmptyState({ icon, title, body, actions }: { icon?: ReactNode; title: string; body: ReactNode; actions?: ReactNode }) {
  return (
    <div className="panel mx-auto flex max-w-[520px] flex-col items-center px-6 py-12 text-center">
      {icon && <div className="mb-5 grid size-14 place-items-center rounded-2xl border border-white/10 bg-white/5 text-[var(--color-champagne)]">{icon}</div>}
      <h2 className="text-[21px] font-semibold">{title}</h2>
      <p className="text-2 mt-2 max-w-[42ch] text-[15px] leading-relaxed">{body}</p>
      {actions && <div className="mt-6 flex flex-wrap justify-center gap-2.5">{actions}</div>}
    </div>
  );
}

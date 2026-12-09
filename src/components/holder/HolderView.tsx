"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform, type MotionValue, type PanInfo } from "motion/react";
import { HOLDER_SLOT_SIZE, type HeldCard } from "@/lib/types";
import { withScheme } from "@/lib/client/url";
import { api, errorMessage, type HolderState } from "@/lib/client/api";
import { haptic, nativeShare } from "@/lib/client/native";
import { useSession, useToast } from "@/components/providers";
import { Card3D } from "@/components/card/Card3D";
import { CardRenderer } from "@/components/card/CardRenderer";
import { cardAspect } from "@/components/card/shape";
import { ConfirmSheet, Segmented, Spinner } from "@/components/ui";
import {
  IconChevronLeft, IconChevronRight, IconClose, IconContact, IconExternal, IconFlip, IconGallery, IconGlobe, IconLink, IconMail, IconPhone, IconPlus, IconShare, IconSparkle, IconTrash,
} from "@/components/icons";

const SLOT_ASPECT = 1.586; // every card sits in a CR80-proportioned slot

interface Rect { x: number; y: number; w: number; h: number }

/* ------------------------------------------------------------------ */
/* One card in the stack — position derives continuously from `pos`.   */
/* ------------------------------------------------------------------ */

function StackCard({ entry, index, pos, spacing, width, active, hidden, onSelect }: { entry: HeldCard; index: number; pos: MotionValue<number>; spacing: number; width: number; active: boolean; hidden: boolean; onSelect: (el: HTMLElement) => void }) {
  const d = useTransform(pos, (p) => index - p);
  const x = useTransform(d, (v) => {
    const a = Math.abs(v);
    const s = Math.sign(v);
    return s * (a <= 1 ? a * spacing : spacing * (1 + (a - 1) * 0.3));
  });
  const z = useTransform(d, (v) => -Math.min(Math.abs(v), 5) * 130);
  const rotateY = useTransform(d, (v) => Math.max(-1, Math.min(1, v)) * -30);
  const rotateZ = useTransform(d, (v) => Math.max(-1, Math.min(1, v)) * 1.5);
  const y = useTransform(d, (v) => -(1 - Math.min(Math.abs(v), 1)) * width * 0.11);
  const scale = useTransform(d, (v) => 1 - Math.min(Math.abs(v), 4) * 0.05);
  const opacity = useTransform(d, (v) => Math.max(0, Math.min(1, 3.6 - Math.abs(v))));
  const dim = useTransform(d, (v) => `brightness(${1 - Math.min(Math.abs(v), 3) * 0.17})`);
  const zIndex = useTransform(d, (v) => 100 - Math.round(Math.abs(v) * 10));
  const ref = useRef<HTMLButtonElement>(null);
  const c = entry.card.spec.content;

  return (
    <motion.div className="absolute left-1/2 top-0" style={{ width, marginLeft: -width / 2, x, y, z, rotateY, rotateZ, scale, opacity, zIndex, transformStyle: "preserve-3d" }}>
      <motion.button
        ref={ref}
        type="button"
        role="option"
        aria-selected={active}
        tabIndex={-1}
        aria-label={`${c.name}${c.company ? `, ${c.company}` : ""}${active ? ". Open card" : ""}`}
        className="stack-card block w-full cursor-pointer rounded-xl outline-none"
        // will-change keeps the dimming a compositor effect; without it every swipe frame re-rasters all the cards
        style={{ filter: dim, willChange: "filter", visibility: hidden ? "hidden" : "visible" }}
        onClick={() => ref.current && onSelect(ref.current)}
        draggable={false}
      >
        <div className="pc-fit" style={{ aspectRatio: String(SLOT_ASPECT) }}>
          <div className="pc-fit-inner" style={{ "--ar": cardAspect(entry.card.spec) } as CSSProperties}>
            <CardRenderer spec={entry.card.spec} slug={entry.card.slug} still={!active} />
          </div>
        </div>
      </motion.button>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* The physical holder: back wall, fanned cards, smoked-glass lip.     */
/* ------------------------------------------------------------------ */

function HolderStack({ entries, index, onIndex, onOpen, openId, label, used }: { entries: HeldCard[]; index: number; onIndex: (i: number) => void; onOpen: (entry: HeldCard, rect: Rect) => void; openId: string | null; label: string; used: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [vp, setVp] = useState({ w: 0, h: 0 });
  const pos = useMotionValue(index);
  const reduce = useReducedMotion();
  const dragStart = useRef(0);
  const dragged = useRef(false);
  const count = entries.length;

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    setW(el.clientWidth);
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    onResize();
    window.addEventListener("resize", onResize);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, []);

  // Sized from the width, but never so tall that the holder fills a short screen (phone in landscape).
  // A tablet held upright has the room for a larger holder.
  const maxByHeight = vp.h > 0 ? vp.h * 0.62 : 430;
  const cap = vp.h > vp.w && w >= 600 ? 560 : 430;
  const cardW = Math.max(Math.min(220, maxByHeight), Math.min(w * 0.74, cap, maxByHeight));
  const cardH = cardW / SLOT_ASPECT;
  const spacing = cardW * 0.42;
  const pocketW = Math.min(w, cardW * 2.3);

  const go = useCallback(
    (target: number, velocity = 0) => {
      const t = Math.max(0, Math.min(count - 1, target));
      onIndex(t);
      if (reduce) pos.set(t);
      else animate(pos, t, { type: "spring", stiffness: 210, damping: 27, mass: 0.9, velocity });
    },
    [count, onIndex, pos, reduce],
  );

  // keep the motion value in sync when the index changes from outside (removal, holder switch)
  useEffect(() => {
    if (Math.abs(pos.get() - index) > 0.01 && !dragged.current) go(index);
  }, [index, go, pos]);

  // wheel / trackpad
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    let acc = 0;
    let lock = 0;
    const onWheel = (e: WheelEvent) => {
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const cur = Math.round(pos.get());
      const dir = Math.sign(delta);
      if ((dir < 0 && cur <= 0) || (dir > 0 && cur >= count - 1)) return; // let the page scroll at the ends
      e.preventDefault();
      const now = performance.now();
      if (now < lock) return;
      acc += delta;
      if (Math.abs(acc) > 50) {
        go(cur + dir);
        acc = 0;
        lock = now + 260;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [count, go, pos]);

  const onPanStart = () => {
    dragStart.current = pos.get();
    dragged.current = false;
  };
  const onPan = (_: PointerEvent, info: PanInfo) => {
    if (Math.abs(info.offset.x) > 6) dragged.current = true;
    let next = dragStart.current - info.offset.x / spacing;
    // rubber band at the ends
    if (next < 0) next = next * 0.32;
    if (next > count - 1) next = count - 1 + (next - (count - 1)) * 0.32;
    pos.set(next);
  };
  const onPanEnd = (_: PointerEvent, info: PanInfo) => {
    const v = -info.velocity.x / spacing;
    const projected = pos.get() + v * 0.18;
    const next = Math.max(0, Math.min(count - 1, Math.round(projected)));
    if (next !== index) haptic("light"); // the card clicks into place (app only)
    go(next, v);
    window.setTimeout(() => (dragged.current = false), 60);
  };

  const select = (i: number, el: HTMLElement) => {
    if (dragged.current) return;
    if (i !== index) return go(i);
    const r = el.getBoundingClientRect();
    onOpen(entries[i], { x: r.left, y: r.top, w: r.width, h: r.height });
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") { e.preventDefault(); go(index + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(index - 1); }
    else if (e.key === "Home") { e.preventDefault(); go(0); }
    else if (e.key === "End") { e.preventDefault(); go(count - 1); }
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const el = wrap.current?.querySelector<HTMLElement>('[aria-selected="true"]');
      if (el) select(index, el);
    }
  };

  const lift = cardW * 0.11;
  const lipTop = lift + cardH * 0.6;
  const stageH = lipTop + cardH * 0.58;

  return (
    <div ref={wrap} className="relative isolate mx-auto w-full max-w-[1000px] select-none" style={{ overflowX: "clip" }}>
      {w > 0 && (
        <div className="relative" style={{ height: stageH + 8 }}>
          {/* back wall of the holder */}
          <div
            aria-hidden
            className="absolute left-1/2 rounded-[30px]"
            style={{ width: pocketW, marginLeft: -pocketW / 2, top: lift + cardH * 0.2, height: stageH - (lift + cardH * 0.2), background: "linear-gradient(180deg, #17171a 0%, #0c0c0e 70%)", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.1), inset 0 30px 60px -20px rgba(0,0,0,0.9), 0 40px 80px -30px rgba(0,0,0,0.9)", border: "1px solid rgba(255,255,255,0.07)" }}
          />

          {/* cards */}
          <motion.div
            role="listbox"
            aria-label={`${label}: ${count} ${count === 1 ? "card" : "cards"}. Use arrow keys to browse, Enter to open.`}
            aria-orientation="horizontal"
            tabIndex={0}
            onKeyDown={onKey}
            onPanStart={onPanStart}
            onPan={onPan}
            onPanEnd={onPanEnd}
            className="holder-stage absolute inset-x-0 top-0 cursor-grab rounded-3xl active:cursor-grabbing"
            style={{ height: stageH, perspective: 1300, perspectiveOrigin: "50% 30%", touchAction: "pan-y", paddingTop: lift }}
          >
            <div className="relative h-full" style={{ transformStyle: "preserve-3d" }}>
              {entries.map((e, i) => (
                <StackCard key={e.cardId} entry={e} index={i} pos={pos} spacing={spacing} width={cardW} active={i === index} hidden={openId === e.cardId} onSelect={(el) => select(i, el)} />
              ))}
            </div>
          </motion.div>

          {/* smoked-glass front lip */}
          <div
            aria-hidden
            className="holder-lip pointer-events-none absolute left-1/2 overflow-hidden rounded-b-[30px] rounded-t-[14px]"
            style={{ zIndex: 200, width: pocketW, marginLeft: -pocketW / 2, top: lipTop, height: stageH - lipTop, border: "1px solid rgba(255,255,255,0.1)", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -20px 40px rgba(0,0,0,0.5), 0 -10px 30px -8px rgba(0,0,0,0.7), 0 30px 60px -20px rgba(0,0,0,0.9)" }}
          >
            <div className="absolute inset-x-0 top-0 h-px" style={{ background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.55) 30%, rgba(216,195,160,0.6) 50%, rgba(255,255,255,0.4) 70%, transparent)" }} />
            <div className="absolute inset-[9px] rounded-b-[22px] rounded-t-[8px] border border-dashed border-white/10" />
            <div className="absolute inset-x-0 bottom-0 flex items-end justify-between px-6 pb-5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/45">{label}</span>
              <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/45">{String(used).padStart(2, "0")} / {HOLDER_SLOT_SIZE}</span>
            </div>
          </div>

          {/* previous / next */}
          {count > 1 && (
            <>
              <button type="button" className="btn btn-icon glass absolute left-0 hidden md:inline-flex" style={{ top: lift + cardH * 0.5 - 22, zIndex: 210 }} onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous card"><IconChevronLeft /></button>
              <button type="button" className="btn btn-icon glass absolute right-0 hidden md:inline-flex" style={{ top: lift + cardH * 0.5 - 22, zIndex: 210 }} onClick={() => go(index + 1)} disabled={index === count - 1} aria-label="Next card"><IconChevronRight /></button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Capacity: ten slots, like the pockets of a real holder.             */
/* ------------------------------------------------------------------ */

function Slots({ used, active, onPick }: { used: number; active: number; onPick: (i: number) => void }) {
  return (
    <div className="flex w-full max-w-[330px] items-center gap-1 sm:w-auto sm:max-w-none sm:gap-[5px]" role="group" aria-label={`${used} of ${HOLDER_SLOT_SIZE} slots used`}>
      {Array.from({ length: HOLDER_SLOT_SIZE }, (_, i) => {
        const filled = i < used;
        return (
          <button
            key={i}
            type="button"
            disabled={!filled}
            onClick={() => onPick(i)}
            aria-label={filled ? `Go to card ${i + 1}` : `Slot ${i + 1}, empty`}
            aria-current={i === active && filled ? "true" : undefined}
            className="group relative grid h-11 min-w-0 flex-1 place-items-center sm:w-[22px] sm:flex-none"
          >
            <span
              className="block h-[22px] w-full max-w-[22px] rounded-[5px] transition-all duration-300"
              style={
                filled
                  ? { background: i === active ? "linear-gradient(180deg,#f7f4ee,#d8c3a0)" : "rgba(244,241,236,0.34)", transform: i === active ? "translateY(-4px)" : "none", boxShadow: i === active ? "0 6px 16px -4px rgba(216,195,160,0.6)" : "none" }
                  : { border: "1px dashed rgba(255,255,255,0.2)" }
              }
            />
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Opened card: shared-element expansion into a 3D view with actions.  */
/* ------------------------------------------------------------------ */

function contactRows(entry: HeldCard) {
  const c = entry.card.spec.content;
  const rows: Array<{ icon: React.ReactNode; label: string; value: string; href: string }> = [];
  if (c.email) rows.push({ icon: <IconMail />, label: "Email", value: c.email, href: `mailto:${c.email}` });
  if (c.phone) rows.push({ icon: <IconPhone />, label: "Phone", value: c.phone, href: `tel:${c.phone.replace(/[^+\d]/g, "")}` });
  if (c.website) rows.push({ icon: <IconGlobe />, label: "Website", value: c.website.replace(/^https?:\/\//, ""), href: withScheme(c.website) });
  for (const s of c.socials ?? []) if (s.url) rows.push({ icon: <IconLink />, label: s.label || s.platform.charAt(0).toUpperCase() + s.platform.slice(1), value: s.url.replace(/^https?:\/\/(www\.)?/, ""), href: withScheme(s.url) });
  return rows;
}

function CardDetail({ entry, from, onClose, onRemoved, onNote }: { entry: HeldCard; from: Rect; onClose: () => void; onRemoved: () => void; onNote: (note: string) => void }) {
  const toast = useToast();
  const reduce = useReducedMotion();
  const target = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const [delta, setDelta] = useState<{ x: number; y: number; s: number } | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [note, setNote] = useState(entry.note ?? "");
  const [savedNote, setSavedNote] = useState(entry.note ?? "");
  const [savingNote, setSavingNote] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  const c = entry.card.spec.content;
  const rows = contactRows(entry);
  const aspect = cardAspect(entry.card.spec);

  // FLIP: measure where the card lands, then spring from the holder position.
  useLayoutEffect(() => {
    const el = target.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const fitW = Math.min(from.w, from.h * aspect);
    setDelta({ x: from.x + from.w / 2 - (r.left + r.width / 2), y: from.y + from.h / 2 - (r.top + r.height / 2), s: fitW / r.width });
  }, [from, aspect]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !confirm && onClose();
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [onClose, confirm]);

  const saveNote = async () => {
    if (note === savedNote) return;
    setSavingNote(true);
    try {
      await api.holder.setNote(entry.cardId, note);
      setSavedNote(note);
      onNote(note);
      toast("Note saved", "success");
    } catch (e) {
      toast(errorMessage(e), "danger");
    } finally {
      setSavingNote(false);
    }
  };

  const share = async () => {
    const url = api.share.pageUrl(entry.card.slug);
    if (nativeShare({ title: `${c.name} — Pocket Card`, url })) return;
    try {
      if (navigator.share) await navigator.share({ title: `${c.name} — Pocket Card`, url });
      else {
        await navigator.clipboard.writeText(url);
        toast("Link copied", "success");
      }
    } catch {
      /* share sheet dismissed */
    }
  };

  const remove = async () => {
    setRemoving(true);
    try {
      await api.holder.remove(entry.cardId);
      toast(`Removed ${c.name}'s card`);
      onRemoved();
    } catch (e) {
      toast(errorMessage(e), "danger");
      setRemoving(false);
      setConfirm(false);
    }
  };

  const spring = reduce ? { duration: 0.2 } : { type: "spring" as const, stiffness: 230, damping: 28, mass: 0.9 };

  return (
    <motion.div className="fixed inset-0 z-[110] overflow-y-auto overscroll-contain" role="dialog" aria-modal="true" aria-label={`${c.name}'s card`} initial={{ opacity: 1 }} exit={{ opacity: 1 }}>
      <motion.div className="scrim-deep fixed inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }} onClick={onClose} aria-hidden />

      <div className="relative mx-auto flex min-h-full w-full max-w-[1080px] flex-col items-center gap-7 px-5 pb-10 pt-[72px] lg:flex-row lg:items-center lg:gap-14 lg:px-10 lg:py-16">
        <button ref={closeBtn} type="button" onClick={onClose} className="btn btn-icon glass fixed right-4 top-4 z-10 sm:right-6 sm:top-6" aria-label="Close card"><IconClose /></button>

        {/* the card */}
        <div className="flex w-full flex-1 items-center justify-center lg:min-h-[520px]">
          <div ref={target} style={{ width: `min(100%, ${aspect >= 1 ? 520 : 520 * aspect}px, ${aspect >= 1 ? "100%" : `calc(56dvh * ${aspect})`})` }}>
            <motion.div
              initial={delta ? { x: delta.x, y: delta.y, scale: delta.s } : false}
              animate={delta ? { x: 0, y: 0, scale: 1 } : undefined}
              exit={delta ? { x: delta.x, y: delta.y, scale: delta.s, transition: reduce ? { duration: 0.15 } : { type: "spring", stiffness: 300, damping: 32 } } : undefined}
              transition={spring}
              style={{ visibility: delta ? "visible" : "hidden", transformOrigin: "50% 50%" }}
              key={delta ? "placed" : "measuring"}
            >
              <Card3D spec={entry.card.spec} slug={entry.card.slug} flipped={flipped} onFlippedChange={setFlipped} flipOnClick />
            </motion.div>
          </div>
        </div>

        {/* details */}
        <motion.div
          className="glass-strong w-full rounded-[28px] p-5 sm:p-6 lg:w-[400px] lg:flex-none"
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16, transition: { duration: 0.18 } }}
          transition={{ ...spring, delay: reduce ? 0 : 0.08 }}
        >
          <h2 className="text-[24px] font-semibold leading-tight">{c.name}</h2>
          {(c.title || c.company) && <p className="text-2 mt-1 text-[15px]">{[c.title, c.company].filter(Boolean).join(" · ")}</p>}
          <p className="text-3 mt-1 text-[12.5px]">Shared by @{entry.owner.handle} · added {new Date(entry.addedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</p>

          <div className="mt-5 grid grid-cols-3 gap-2">
            <a className="btn btn-primary !px-2" href={api.share.vcardUrl(entry.card.slug)} download><IconContact />Save</a>
            <button type="button" className="btn !px-2" onClick={share}><IconShare />Share</button>
            <button type="button" className="btn !px-2" onClick={() => setFlipped((f) => !f)} aria-pressed={flipped}><IconFlip />Flip</button>
          </div>

          {rows.length > 0 && (
            <ul className="mt-5 overflow-hidden rounded-2xl border border-white/8 bg-white/[0.03]">
              {rows.map((r, i) => (
                <li key={i} className={i ? "border-t border-white/8" : ""}>
                  <a href={r.href} target={r.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="flex min-h-[54px] items-center gap-3 px-3.5 py-2 transition-colors hover:bg-white/5">
                    <span className="grid size-8 flex-none place-items-center rounded-full bg-white/6 text-[var(--color-champagne)] [&_svg]:size-[17px]">{r.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="text-3 block text-[11.5px] font-medium">{r.label}</span>
                      <span className="block truncate text-[14.5px]">{r.value}</span>
                    </span>
                    <IconExternal size={15} className="flex-none text-white/30" />
                  </a>
                </li>
              ))}
            </ul>
          )}

          <label className="mt-5 block">
            <span className="field-label">Note</span>
            <textarea className="input" rows={3} maxLength={500} placeholder="Where you met, what to follow up on…" value={note} onChange={(e) => setNote(e.target.value)} onBlur={saveNote} />
          </label>
          <div className="mt-3 flex items-center justify-between gap-3">
            <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirm(true)}><IconTrash />Remove</button>
            <button type="button" className="btn btn-sm" onClick={saveNote} disabled={note === savedNote || savingNote}>{savingNote && <Spinner />}Save Note</button>
          </div>
          <Link href={`/c/${entry.card.slug}`} className="text-2 mt-4 inline-flex min-h-11 items-center gap-1.5 text-[13.5px] hover:text-[var(--text-1)]">Open public page <IconExternal size={14} /></Link>
        </motion.div>
      </div>

      <ConfirmSheet open={confirm} onClose={() => setConfirm(false)} onConfirm={remove} busy={removing} title="Remove this card?" body={`${c.name}'s card will leave your holder. You can add it again from their link.`} confirmLabel="Remove Card" />
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* Empty holder                                                        */
/* ------------------------------------------------------------------ */

function EmptyHolder() {
  const reduce = useReducedMotion();
  return (
    <div className="mx-auto flex max-w-[620px] flex-col items-center pt-4 text-center">
      <div className="relative mb-9 w-full max-w-[460px]" style={{ aspectRatio: "460 / 300" }} aria-hidden>
        <div className="absolute inset-x-[2%] bottom-0 top-[30%] rounded-[30px] border border-white/8" style={{ background: "linear-gradient(180deg,#17171a,#0c0c0e 70%)", boxShadow: "inset 0 30px 60px -20px rgba(0,0,0,0.9), 0 40px 80px -30px rgba(0,0,0,0.9)" }} />
        {[0, 1, 2].map((i) => (
          <motion.div
            key={i}
            className="absolute left-1/2 rounded-[14px] border border-dashed"
            style={{ width: "62%", aspectRatio: "1.586", marginLeft: "-31%", top: `${4 + i * 3}%`, borderColor: `rgba(216,195,160,${0.5 - i * 0.16})`, background: `linear-gradient(140deg, rgba(216,195,160,${0.08 - i * 0.02}), rgba(255,255,255,0.01))`, zIndex: 3 - i, scale: 1 - i * 0.07 }}
            animate={reduce ? undefined : { y: [0, -7 + i * 2, 0], rotate: [i * -2.5, i * -2.5 + 1, i * -2.5] }}
            transition={{ duration: 6 + i, repeat: Infinity, ease: "easeInOut", delay: i * 0.4 }}
          >
            {i === 0 && (
              <div className="flex h-full flex-col justify-between p-[9%] text-left">
                <span className="block h-2.5 w-[30%] rounded-full bg-white/10" />
                <span>
                  <span className="block h-3 w-[52%] rounded-full" style={{ background: "rgba(216,195,160,0.4)" }} />
                  <span className="mt-2 block h-2 w-[36%] rounded-full bg-white/10" />
                </span>
              </div>
            )}
          </motion.div>
        ))}
        <div className="absolute inset-x-[2%] bottom-0 top-[58%] z-10 rounded-b-[30px] rounded-t-[14px] border border-white/10" style={{ background: "linear-gradient(180deg, rgba(34,34,38,0.82), rgba(14,14,16,0.95))", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.22), 0 -10px 30px -8px rgba(0,0,0,0.7)" }}>
          <div className="absolute inset-[9px] rounded-b-[22px] rounded-t-[8px] border border-dashed border-white/10" />
          <div className="absolute inset-x-0 bottom-0 flex justify-between px-6 pb-4 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/45"><span>Holder 01</span><span>00 / {HOLDER_SLOT_SIZE}</span></div>
        </div>
      </div>
      <h2 className="text-[26px] font-semibold">Your holder is ready for its first card</h2>
      <p className="text-2 mt-3 max-w-[46ch] text-[15.5px] leading-relaxed">When someone shares their Pocket Card, open the link or scan the QR and choose Add to My Holder. It will slide into a slot right here.</p>
      <div className="mt-7 flex flex-wrap justify-center gap-2.5">
        <Link href="/cards/new" className="btn btn-primary"><IconSparkle />Create My Card</Link>
        <Link href="/gallery" className="btn"><IconGallery />Browse Designs</Link>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page view                                                           */
/* ------------------------------------------------------------------ */

export function HolderView() {
  const { user, setUser } = useSession();
  const toast = useToast();
  const [state, setState] = useState<HolderState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [holder, setHolder] = useState(0);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState<{ entry: HeldCard; rect: Rect } | null>(null);
  const [expanding, setExpanding] = useState(false);
  // Once an opened card has finished flying out, the holder behind it is fully covered on the
  // low-power tier (opaque scrim), so it can stop being drawn until the card closes again.
  const [covered, setCovered] = useState(false);
  const isOpen = !!open;
  useEffect(() => {
    if (!isOpen) return;
    const t = window.setTimeout(() => setCovered(true), 500);
    return () => {
      window.clearTimeout(t);
      setCovered(false);
    };
  }, [isOpen]);

  const load = useCallback(async () => {
    try {
      setState(await api.holder.get());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    let alive = true;
    api.holder
      .get()
      .then((s) => {
        if (!alive) return;
        setState(s);
        setError(null);
      })
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, []);

  const holders = Math.max(1, state ? Math.ceil(state.capacity / HOLDER_SLOT_SIZE) : (user?.holders ?? 1));
  const pageEntries = useMemo(() => (state ? state.entries.slice(holder * HOLDER_SLOT_SIZE, (holder + 1) * HOLDER_SLOT_SIZE) : []), [state, holder]);
  const safeIndex = Math.min(index, Math.max(0, pageEntries.length - 1));
  const current = pageEntries[safeIndex];
  const full = !!state && state.used >= state.capacity;

  const addHolder = async () => {
    setExpanding(true);
    try {
      const u = await api.holder.expand();
      setUser(u);
      await load();
      setHolder(u.holders - 1);
      setIndex(0);
      toast(`Holder ${String(u.holders).padStart(2, "0")} added`, "success");
    } catch (e) {
      toast(errorMessage(e), "danger");
    } finally {
      setExpanding(false);
    }
  };

  if (error && !state)
    return (
      <div className="panel mx-auto mt-10 max-w-[460px] p-8 text-center">
        <h2 className="text-[20px] font-semibold">Couldn&rsquo;t open your holder</h2>
        <p className="text-2 mt-2 text-[15px]">{error}</p>
        <button type="button" className="btn mt-5" onClick={load}>Try Again</button>
      </div>
    );

  if (!state)
    return (
      <div className="mx-auto max-w-[760px] pt-6">
        <div className="skeleton mx-auto h-8 w-48" />
        <div className="skeleton mx-auto mt-10 h-[340px] w-full rounded-[30px]" />
      </div>
    );

  const label = `Holder ${String(holder + 1).padStart(2, "0")}`;

  return (
    <div>
      <header className="mb-2 flex flex-wrap items-end justify-between gap-4 sm:mb-4">
        <div>
          <p className="eyebrow mb-2">Card Holder</p>
          <h1 className="text-[30px] font-semibold leading-[1.08] sm:text-[38px]">{state.used === 0 ? "Holder" : `${state.used} ${state.used === 1 ? "card" : "cards"} collected`}</h1>
        </div>
        {holders > 1 && (
          <Segmented label="Choose holder" value={String(holder)} onChange={(v) => { setHolder(Number(v)); setIndex(0); }} options={Array.from({ length: holders }, (_, i) => ({ value: String(i), label: `Holder ${i + 1}` }))} />
        )}
      </header>

      {state.used === 0 ? (
        <EmptyHolder />
      ) : pageEntries.length === 0 ? (
        <div className="panel mx-auto mt-10 max-w-[460px] p-8 text-center">
          <h2 className="text-[20px] font-semibold">{label} is empty</h2>
          <p className="text-2 mt-2 text-[15px]">New cards you collect will land here once your other holders are full.</p>
        </div>
      ) : (
        <>
          <div className="holder-under pt-6 sm:pt-8" data-covered={covered}>
            <HolderStack key={holder} entries={pageEntries} index={safeIndex} onIndex={setIndex} onOpen={(entry, rect) => setOpen({ entry, rect })} openId={open?.entry.cardId ?? null} label={label} used={pageEntries.length} />
          </div>

          <div className="mx-auto mt-6 flex max-w-[560px] flex-col items-center text-center">
            <AnimatePresence mode="wait">
              {current && (
                <motion.div key={current.cardId} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }}>
                  <p className="text-[19px] font-semibold">{current.card.spec.content.name}</p>
                  <p className="text-2 mt-0.5 text-[14px]">{[current.card.spec.content.title, current.card.spec.content.company].filter(Boolean).join(" · ") || `@${current.owner.handle}`}</p>
                  {current.note && <p className="text-3 mx-auto mt-1.5 line-clamp-1 max-w-[40ch] text-[13px] italic">“{current.note}”</p>}
                </motion.div>
              )}
            </AnimatePresence>
            <div className="mt-4 flex w-full items-center justify-center gap-4">
              <Slots used={pageEntries.length} active={safeIndex} onPick={setIndex} />
              <span className="text-2 hidden text-[13.5px] font-medium tabular-nums sm:inline">{pageEntries.length}/{HOLDER_SLOT_SIZE}</span>
            </div>
            <p className="text-3 mt-2 text-[12.5px]"><span className="text-2 font-medium tabular-nums sm:hidden">{pageEntries.length} of {HOLDER_SLOT_SIZE} slots. </span><span className="coarse-only">Swipe to browse, tap the front card to open it.</span><span className="fine-only">Swipe or use arrow keys to browse. Tap the front card to open it.</span></p>
          </div>
        </>
      )}

      {full && (
        <div className="panel mx-auto mt-8 flex max-w-[560px] flex-wrap items-center justify-between gap-4 p-5">
          <div className="min-w-0">
            <p className="text-[15.5px] font-semibold">Every slot is taken</p>
            <p className="text-2 mt-0.5 text-[13.5px]">Add another holder for {HOLDER_SLOT_SIZE} more cards.</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={addHolder} disabled={expanding}>{expanding ? <Spinner /> : <IconPlus />}Add Holder</button>
        </div>
      )}

      <AnimatePresence>
        {open && (
          <CardDetail
            key={open.entry.cardId}
            entry={open.entry}
            from={open.rect}
            onClose={() => setOpen(null)}
            onNote={(note) => setState((s) => (s ? { ...s, entries: s.entries.map((e) => (e.cardId === open.entry.cardId ? { ...e, note } : e)) } : s))}
            onRemoved={() => {
              setState((s) => (s ? { ...s, used: s.used - 1, entries: s.entries.filter((e) => e.cardId !== open.entry.cardId) } : s));
              setIndex((i) => Math.max(0, i - 1));
              setOpen(null);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

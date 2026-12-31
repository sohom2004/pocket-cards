"use client";
/**
 * The card editor: live preview, form tabs, autosave.
 *
 * Contents (line):
 *    35  Tabs and previews
 *    81  Form pieces
 *   135  CardEditor: loading, saving, uploads
 *   341  CardEditor: tabs
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useCallback, useDeferredValue, useEffect, useRef, useState, type ReactNode } from "react";
import { ANIMATIONS, EFFECTS, FINISHES, FORMATS, PALETTES, TYPOGRAPHY, getFont, type EffectId } from "@/lib/catalog";
import type { Card, CardContent, CardPalette, CardSpec, SocialLink } from "@/lib/types";
import { api, errorMessage } from "@/lib/client/api";
import { coloursBefore, keepColoursBefore } from "@/lib/client/colours-before";
import { clearHandedOffCard, peekHandedOffCard } from "@/lib/client/card-handoff";
import { contrast, normalizeHex, readPictureTone } from "@/lib/client/color";
import { useSession, useToast } from "@/components/providers";
import { BackgroundPreview } from "@/components/card/BackgroundPreview";
import { Card3D, CardFit } from "@/components/card/Card3D";
import { setsWordColors } from "@/components/card/PhotoShade";
import { PrintFace } from "@/components/print/PrintFace";
import { MOTION_FAMILIES } from "@/lib/motion";
import { useLogoInk } from "@/lib/client/use-logo-ink";
import { planPrint } from "@/lib/print-spec";
import { hiddenByMotion, layoutsFor, showsSiteLook, withEffect, withPalette, withPicture, withSiteLook } from "@/lib/restyle";
import { backgroundLabel } from "@/lib/site-background";
import { ConfirmSheet, Field, Segmented, Spinner, Switch } from "@/components/ui";
import { PublishSheet, ShareSheet } from "./ShareSheet";
import { IconCheck, IconChevronLeft, IconClose, IconFlip, IconGallery, IconGem, IconPlus, IconPrint, IconShare, IconStar, IconStarFill, IconTrash, IconUpload } from "@/components/icons";

type Tab = "content" | "format" | "style" | "colour" | "effect" | "finish" | "back";
const TABS: Array<{ value: Tab; label: string }> = [
  { value: "content", label: "Content" },
  { value: "format", label: "Format" },
  { value: "style", label: "Layout & Type" },
  { value: "colour", label: "Palette" },
  { value: "effect", label: "Effect" },
  { value: "finish", label: "Motion & Finish" },
  { value: "back", label: "Back" },
];
const PLATFORMS: SocialLink["platform"][] = ["linkedin", "x", "instagram", "github", "dribbble", "behance", "youtube", "tiktok", "facebook", "website", "other"];
const PALETTE_KEYS: Array<{ key: keyof CardPalette; label: string }> = [
  { key: "background", label: "Background" },
  { key: "surface", label: "Surface" },
  { key: "ink", label: "Text" },
  { key: "muted", label: "Secondary text" },
  { key: "accent", label: "Accent" },
  { key: "accent2", label: "Second accent" },
];

/**
 * The live preview. Memoised and fed a deferred spec, so a keystroke updates the form field
 * first and the (much heavier) card right after, instead of both in one blocking render.
 */
const Preview = memo(function Preview({ spec, slug, flipped, onFlippedChange }: { spec: CardSpec; slug: string; flipped: boolean; onFlippedChange: (f: boolean) => void }) {
  return (
    <CardFit spec={spec} aspect={null} className="h-[min(30dvh,250px)] w-full lg:h-[380px]">
      <Card3D key={`${spec.format}-${spec.orientation}-${spec.animation}`} spec={spec} slug={slug} flipped={flipped} onFlippedChange={onFlippedChange} flipOnClick ambient={false} />
    </CardFit>
  );
});

/** The same card as it goes to paper: flat inks, no movement. */
const PrintPreview = memo(function PrintPreview({ spec, slug, side }: { spec: CardSpec; slug: string; side: "front" | "back" }) {
  const { moved, omitted } = planPrint(spec, useLogoInk(spec.content.logoUrl));
  return (
    <>
      <CardFit spec={spec} aspect={null} className="h-[min(30dvh,250px)] w-full lg:h-[380px]">
        <PrintFace spec={spec} slug={slug} side={side} />
      </CardFit>
      {moved.length > 0 && <p className="text-3 mt-2 text-center text-[12.5px]">On the back, because the front is full: {moved.join(", ")}</p>}
      {omitted.length > 0 && <p role="alert" className="text-2 mt-2 text-center text-[12.5px]">Does not fit at a readable size, and will not be printed: {omitted.join(", ")}</p>}
    </>
  );
});

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="mb-7 last:mb-0">
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {hint && <p className="text-3 mt-0.5 text-[12.5px] leading-snug">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Options<T extends string>({ label, items, value, onChange, cols = "grid-cols-2", render }: { label: string; items: ReadonlyArray<{ id: T; label: string; description?: string }>; value: T; onChange: (v: T) => void; cols?: string; render?: (item: { id: T; label: string; description?: string }) => ReactNode }) {
  return (
    <div role="radiogroup" aria-label={label} className={`grid gap-2 ${cols}`}>
      {items.map((it) => (
        <button key={it.id} type="button" role="radio" aria-checked={it.id === value} className="tile" onClick={() => onChange(it.id)}>
          {render ? render(it) : (
            <>
              <span className="tile-title">{it.label}</span>
              {it.description && <span className="tile-desc line-clamp-2">{it.description}</span>}
            </>
          )}
        </button>
      ))}
    </div>
  );
}

function HexField({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const [text, setText] = useState(value);
  // Follow the committed value (palette preset, colour picker) without an effect.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  const commit = (raw: string) => {
    const hex = normalizeHex(raw, "");
    // Leaving the field without a new colour is no edit.
    if (hex && hex !== normalizeHex(value)) onChange(hex);
    else setText(value);
  };
  return (
    <label className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.03] p-2 pr-3">
      <span className="relative size-10 flex-none overflow-hidden rounded-lg border border-white/15" style={{ background: value }}>
        <input type="color" value={normalizeHex(value)} onChange={(e) => onChange(e.target.value)} className="absolute -inset-2 size-[calc(100%+16px)] cursor-pointer opacity-0" aria-label={`${label} colour picker`} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="text-3 block text-[11.5px] font-medium">{label}</span>
        <input className="w-full bg-transparent font-mono text-[14px] uppercase outline-none" value={text} onChange={(e) => setText(e.target.value)} onBlur={(e) => commit(e.target.value)} onKeyDown={(e) => e.key === "Enter" && commit(e.currentTarget.value)} maxLength={7} spellCheck={false} aria-label={`${label} hex value`} />
      </span>
    </label>
  );
}

export function CardEditor({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const { user } = useSession();
  // A card just created by the wizard renders at once; otherwise it is fetched below.
  const [seeded] = useState(() => peekHandedOffCard(id));
  const [card, setCard] = useState<Card | null>(seeded);
  const [spec, setSpec] = useState<CardSpec | null>(seeded?.spec ?? null);
  const previewSpec = useDeferredValue(spec);
  const [name, setName] = useState(seeded?.name ?? "");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("content");
  const [flipped, setFlipped] = useState(false);
  const [view, setView] = useState<"animated" | "print">("animated");
  const [status, setStatus] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [sheet, setSheet] = useState<"share" | "publish" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const pending = useRef<{ name?: string; spec?: CardSpec } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const inFlight = useRef<Promise<void> | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadTarget = useRef<"logo" | "avatar" | "background">("logo");

  useEffect(() => {
    if (seeded) {
      clearHandedOffCard(id);
      return;
    }
    let alive = true;
    api.cards.get(id).then((c) => {
      if (!alive) return;
      setCard(c);
      setSpec(c.spec);
      setName(c.name);
    }).catch((e) => alive && setLoadError(errorMessage(e)));
    return () => { alive = false; };
  }, [id, seeded]);

  const flush = useCallback(async (): Promise<void> => {
    // Saves run one at a time so an older request can never land after a newer one.
    while (inFlight.current) await inFlight.current;
    const body = pending.current;
    if (!body) return;
    pending.current = null;
    setStatus("saving");
    const run = (async () => {
      try {
        const saved = await api.cards.update(id, body);
        if (!pending.current) setCard(saved);
        // The server measured a new logo; the preview needs that too.
        const mark = saved.spec.content.logoMark;
        if (mark) setSpec((cur) => (cur && cur.content.logoUrl === mark.url && cur.content.logoMark?.url !== mark.url ? { ...cur, content: { ...cur.content, logoMark: mark } } : cur));
        setStatus(pending.current ? "dirty" : "saved");
      } catch (e) {
        // Newer edits win; only keep fields that haven't been edited since.
        pending.current = { ...body, ...(pending.current ?? {}) };
        setStatus("error");
        toast(errorMessage(e), "danger");
      }
    })();
    inFlight.current = run;
    try {
      await run;
    } finally {
      inFlight.current = null;
    }
  }, [id, toast]);

  const queue = useCallback((patch: { name?: string; spec?: CardSpec }) => {
    pending.current = { ...(pending.current ?? {}), ...patch };
    setStatus("dirty");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 650);
  }, [flush]);

  // save anything outstanding when leaving
  useEffect(() => () => { window.clearTimeout(timer.current); void flush(); }, [flush]);

  const update = useCallback((fn: (s: CardSpec) => CardSpec) => {
    setSpec((cur) => {
      if (!cur) return cur;
      const next = fn(cur);
      queue({ spec: next });
      return next;
    });
  }, [queue]);
  const setContent = (patch: Partial<CardContent>) => update((s) => ({ ...s, content: { ...s.content, ...patch } }));

  const pickFile = (target: "logo" | "avatar" | "background") => {
    uploadTarget.current = target;
    fileInput.current?.click();
  };
  const onFile = async (file: File) => {
    const target = uploadTarget.current;
    setUploading(target);
    try {
      const [{ url }, tone] = await Promise.all([api.uploads.create(file, target === "logo" ? "logo" : "photo"), target === "background" ? readPictureTone(file) : undefined]);
      if (target === "logo") setContent({ logoUrl: url, logoMark: undefined });
      else if (target === "avatar") setContent({ avatarUrl: url });
      else update((s) => {
        const next = withPicture(s, url, tone);
        // A second picture in a row still leads back to the colours from before the first.
        if (next.palette !== s.palette) keepColoursBefore(id, next.palette, coloursBefore(id, s.palette) ?? s);
        return next;
      });
    } catch (e) {
      toast(errorMessage(e), "danger");
    } finally {
      setUploading(null);
    }
  };

  const removePicture = () => update((s) => {
    const before = coloursBefore(id, s.palette);
    // The background's own colours were put aside with the palette.
    const own = before && before.background.effect === s.background.effect ? before.background : s.background;
    return { ...s, palette: before?.palette ?? s.palette, background: { ...s.background, colors: own.colors, angle: own.angle, texture: own.texture, motion: own.motion, imageUrl: undefined, imageOpacity: undefined, imageTone: undefined, soft: undefined } };
  });

  const togglePrimary = async () => {
    if (!card) return;
    try {
      const saved = await api.cards.update(id, { primary: !card.primary });
      setCard(saved);
      toast(saved.primary ? "Set as your primary card" : "No longer your primary card", "success");
    } catch (e) {
      toast(errorMessage(e), "danger");
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      pending.current = null;
      window.clearTimeout(timer.current);
      await api.cards.remove(id);
      toast("Card deleted");
      router.replace("/cards");
    } catch (e) {
      toast(errorMessage(e), "danger");
      setBusy(false);
    }
  };

  if (loadError)
    return (
      <div className="panel mx-auto mt-10 max-w-[460px] p-8 text-center">
        <h1 className="text-[20px] font-semibold">This card isn&rsquo;t available</h1>
        <p className="text-2 mt-2 text-[15px]">{loadError}</p>
        <Link href="/cards" className="btn mt-5">Back to My Cards</Link>
      </div>
    );
  if (!card || !spec)
    return (
      <div className="grid gap-8 lg:grid-cols-[1fr_440px]">
        <div className="skeleton h-[320px] rounded-[26px]" />
        <div className="skeleton h-[520px] rounded-[26px]" />
      </div>
    );

  const c = spec.content;
  const inkContrast = contrast(spec.palette.ink, spec.palette.background);
  const imageUrl = spec.background.imageUrl;

  return (
    <div>
      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ""; }} />

      {/* toolbar */}
      <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-3">
        <Link href="/cards" className="btn btn-icon btn-ghost" aria-label="Back to My Cards"><IconChevronLeft /></Link>
        <div className="min-w-0 flex-1 basis-[200px]">
          <input className="min-h-11 w-full truncate rounded-lg bg-transparent px-1 py-1 text-[22px] font-semibold tracking-tight outline-none hover:bg-white/5 focus:bg-white/5 sm:text-[26px]" value={name} aria-label="Card name" maxLength={60} onChange={(e) => { setName(e.target.value); if (e.target.value.trim()) queue({ name: e.target.value.trim() }); }} />
          <p className="text-3 flex items-center gap-1.5 px-1 text-[12.5px]" aria-live="polite">
            {status === "saving" ? <><Spinner className="!size-3 !border-[1.5px]" />Saving…</> : status === "dirty" ? "Unsaved changes" : status === "error" ? <span style={{ color: "var(--color-oxblood-soft)" }}>Couldn&rsquo;t save. Changes will retry on your next edit.</span> : <><IconCheck size={13} className="text-[var(--color-sage)]" />All changes saved</>}
          </p>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto sm:flex-wrap">
          <button type="button" className="btn btn-primary min-w-0 flex-1 max-[339px]:!px-3 sm:flex-none" onClick={() => setSheet("share")}><IconShare className="max-[339px]:hidden" />Share</button>
          <Link href={`/print/${id}`} className="btn flex-none max-sm:w-11 max-sm:!px-0"><IconPrint /><span className="hidden sm:inline">Print</span><span className="sr-only sm:hidden">Print</span></Link>
          <button type="button" className="btn flex-none max-sm:w-11 max-sm:!px-0" onClick={() => { window.clearTimeout(timer.current); void flush(); setSheet("publish"); }}><IconGallery /><span className="hidden sm:inline">Publish</span><span className="sr-only sm:hidden">Publish to gallery</span></button>
          <button type="button" className="btn btn-icon flex-none" onClick={togglePrimary} aria-pressed={card.primary} aria-label={card.primary ? "Primary card. Unset primary" : "Set as primary card"} title={card.primary ? "Primary card" : "Set as primary"}>{card.primary ? <IconStarFill className="text-[var(--color-champagne)]" /> : <IconStar />}</button>
          <button type="button" className="btn btn-icon btn-danger flex-none" onClick={() => setSheet("delete")} aria-label="Delete card"><IconTrash /></button>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)] lg:gap-10">
        {/* live preview */}
        <div className="editor-preview sticky top-2 z-20 -mx-5 px-5 pb-3 pt-1 sm:mx-0 sm:px-0 lg:top-[104px]">
          <div className="mx-auto w-full max-w-[560px] lg:py-10">
            {view === "print"
              ? <PrintPreview spec={previewSpec ?? spec} slug={card.slug} side={flipped ? "back" : "front"} />
              : <Preview spec={previewSpec ?? spec} slug={card.slug} flipped={flipped} onFlippedChange={setFlipped} />}
          </div>
          <div className="mt-3 flex flex-wrap justify-center gap-2 lg:mt-0">
            <Segmented label="Card version" value={view} onChange={setView} options={[{ value: "animated", label: "Animated" }, { value: "print", label: "Print" }]} />
            <Segmented label="Card side" value={flipped ? "back" : "front"} onChange={(v) => setFlipped(v === "back")} options={[{ value: "front", label: "Front" }, { value: "back", label: <span className="inline-flex items-center gap-1.5"><IconFlip size={14} />Back</span> }]} />
          </div>
        </div>

        {/* panels */}
        <div className="min-w-0">
          <div className="scroll-fade-x -mx-5 mb-4 overflow-x-auto pl-5 no-scrollbar sm:mx-0 sm:pl-0">
            <Segmented label="Editor section" value={tab} onChange={(t) => { setTab(t); if (t === "back") setFlipped(true); else if (tab === "back") setFlipped(false); }} options={TABS} className="!max-w-none" />
          </div>
          <div className="panel p-5 sm:p-6">
            {tab === "content" && (
              <>
                <Group title="Identity">
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <Field label="Name" className="sm:col-span-2"><input className="input" value={c.name} maxLength={80} onChange={(e) => setContent({ name: e.target.value })} /></Field>
                    <Field label="Title"><input className="input" value={c.title ?? ""} maxLength={100} onChange={(e) => setContent({ title: e.target.value })} /></Field>
                    <Field label="Company"><input className="input" value={c.company ?? ""} maxLength={100} onChange={(e) => setContent({ company: e.target.value })} /></Field>
                    <Field label="Tagline" className="sm:col-span-2"><input className="input" value={c.tagline ?? ""} onChange={(e) => setContent({ tagline: e.target.value })} maxLength={80} /></Field>
                  </div>
                </Group>
                <Group title="Contact">
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <Field label="Email"><input className="input" type="email" inputMode="email" value={c.email ?? ""} maxLength={254} onChange={(e) => setContent({ email: e.target.value })} /></Field>
                    <Field label="Phone"><input className="input" type="tel" inputMode="tel" value={c.phone ?? ""} maxLength={40} onChange={(e) => setContent({ phone: e.target.value })} /></Field>
                    <Field label="Website"><input className="input" inputMode="url" value={c.website ?? ""} maxLength={300} onChange={(e) => setContent({ website: e.target.value })} /></Field>
                    <Field label="Address"><input className="input" value={c.address ?? ""} maxLength={300} onChange={(e) => setContent({ address: e.target.value })} /></Field>
                  </div>
                </Group>
                <Group title="Links">
                  <ul className="flex flex-col gap-2.5">
                    {(c.socials ?? []).map((s, i) => (
                      <li key={i} className="flex gap-2">
                        <select className="input !w-[128px] flex-none" value={s.platform} aria-label="Platform" onChange={(e) => setContent({ socials: c.socials.map((x, j) => (j === i ? { ...x, platform: e.target.value as SocialLink["platform"] } : x)) })}>
                          {PLATFORMS.map((p) => <option key={p} value={p}>{p === "x" ? "X" : p.charAt(0).toUpperCase() + p.slice(1)}</option>)}
                        </select>
                        <input className="input min-w-0 flex-1" placeholder="https://" inputMode="url" aria-label="Link URL" maxLength={500} value={s.url} onChange={(e) => setContent({ socials: c.socials.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} />
                        <button type="button" className="btn btn-icon flex-none" aria-label="Remove link" onClick={() => setContent({ socials: c.socials.filter((_, j) => j !== i) })}><IconClose size={16} /></button>
                      </li>
                    ))}
                  </ul>
                  {(c.socials ?? []).length < 6 && <button type="button" className="btn btn-sm mt-3 !min-h-11" onClick={() => setContent({ socials: [...(c.socials ?? []), { platform: "linkedin", url: "" }] })}><IconPlus />Add Link</button>}
                </Group>
                <Group title="Images">
                  <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15.5rem),1fr))]">
                    {(["logo", "avatar"] as const).map((k) => {
                      const url = k === "logo" ? c.logoUrl : c.avatarUrl;
                      return (
                        <div key={k} className="flex min-w-0 items-center gap-3 overflow-hidden rounded-2xl border border-white/8 bg-white/[0.03] p-2.5">
                          <div className="grid size-14 flex-none place-items-center overflow-hidden rounded-xl border border-white/10 bg-white/5">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {url ? <img src={url} alt="" className="size-full object-contain" /> : uploading === k ? <Spinner /> : <IconUpload className="text-[var(--text-3)]" />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13.5px] font-semibold">{k === "logo" ? "Logo" : "Photo"}</p>
                            <div className="mt-1 flex flex-wrap gap-1.5">
                              <button type="button" className="btn btn-sm !min-h-9 !px-3" onClick={() => pickFile(k)}>{url ? "Replace" : "Upload"}</button>
                              {url && <button type="button" className="btn btn-sm btn-ghost !min-h-9 !px-2.5" onClick={() => setContent(k === "logo" ? { logoUrl: undefined, logoMark: undefined } : { avatarUrl: undefined })}>Remove</button>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Group>
              </>
            )}

            {tab === "format" && (
              <>
                <Group title="Format" hint="True physical proportions. Custom shapes come from the Premium generator.">
                  <Options label="Format" value={spec.format} items={FORMATS.filter((f) => f.id !== "custom" || !!spec.customShape)} onChange={(v) => update((s) => ({ ...s, format: v, cornerRadiusMm: undefined }))} render={(f) => {
                    const def = FORMATS.find((x) => x.id === f.id)!;
                    return (<><span className="tile-title flex items-center gap-1.5">{def.label}{"premium" in def && def.premium && <IconGem size={13} className="text-[var(--color-champagne)]" />}</span><span className="tile-desc">{def.widthMm} × {def.heightMm} mm</span></>);
                  }} />
                  {!spec.customShape && <p className="text-3 mt-3 flex items-center gap-2 text-[12.5px]"><IconGem size={14} className="text-[var(--color-champagne)]" />{user?.premium ? "Want a custom silhouette? Create a new card with Custom Design switched on." : "Custom silhouettes are part of Premium."}</p>}
                </Group>
                <Group title="Orientation">
                  <Segmented label="Orientation" value={spec.orientation} onChange={(v) => update((s) => ({ ...s, orientation: v }))} options={[{ value: "landscape", label: "Landscape" }, { value: "portrait", label: "Portrait" }]} />
                </Group>
                {(() => {
                  const f = FORMATS.find((x) => x.id === spec.format)!;
                  if (f.shape !== "rect" && f.shape !== "ticket") return null;
                  const r = spec.cornerRadiusMm ?? f.radiusMm;
                  return (
                    <Group title="Corner radius">
                      <div className="flex items-center gap-4">
                        <input type="range" className="range" min={0} max={8} step={0.2} value={r} style={{ "--fill": `${(r / 8) * 100}%` } as React.CSSProperties} onChange={(e) => update((s) => ({ ...s, cornerRadiusMm: Number(e.target.value) }))} aria-label="Corner radius in millimetres" />
                        <span className="text-2 w-14 flex-none text-right text-[13.5px] tabular-nums">{r.toFixed(1)} mm</span>
                      </div>
                    </Group>
                  );
                })()}
              </>
            )}

            {tab === "style" && (
              <>
                <Group title="Layout"><Options label="Layout" value={spec.layout} items={layoutsFor(spec)} onChange={(v) => update((s) => ({ ...s, layout: v }))} /></Group>
                <Group title="Typography">
                  <Options label="Typography" value={spec.typography} items={TYPOGRAPHY} onChange={(v) => update((s) => ({ ...s, typography: v }))} render={(t) => {
                    const def = TYPOGRAPHY.find((x) => x.id === t.id)!;
                    return (<><span className="text-[19px] leading-tight" style={{ fontFamily: `var(${getFont(def.display).cssVar})`, fontWeight: def.displayWeight, letterSpacing: `${def.displayTracking}em` }}>{def.label}</span><span className="tile-desc line-clamp-2">{def.description}</span></>);
                  }} />
                </Group>
              </>
            )}

            {tab === "colour" && (
              <>
                <Group title="Curated palettes" hint={!spec.siteLook ? undefined : showsSiteLook(spec) ? "Other colours replace your website background. You can bring it back under Effect." : "To get your website background back, choose it under Effect."}>
                  <div role="radiogroup" aria-label="Palette" className="grid grid-cols-2 gap-2">
                    {PALETTES.map((p) => {
                      const active = p.background === spec.palette.background && p.accent === spec.palette.accent && p.ink === spec.palette.ink;
                      return (
                        <button key={p.id} type="button" role="radio" aria-checked={active} className="tile !gap-2.5" onClick={() => update((s) => withPalette(s, { background: p.background, surface: p.surface, ink: p.ink, muted: p.muted, accent: p.accent, accent2: p.accent2 }))}>
                          <span className="flex h-8 overflow-hidden rounded-lg border border-white/12" aria-hidden>
                            {[p.background, p.surface, p.accent, p.accent2, p.ink].map((col, i) => <span key={i} className="flex-1" style={{ background: col }} />)}
                          </span>
                          <span className="tile-title">{p.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </Group>
                <Group title="Custom colours" hint="Type a hex value or use the picker.">
                  <div className="grid gap-2 sm:grid-cols-2">
                    {setsWordColors(spec) && <p className="text-3 text-[12.5px] sm:col-span-2">On a photo the text is white or near-black, so that it can be read. The two text colours show again without the photo.</p>}
                    {PALETTE_KEYS.map(({ key, label }) => <HexField key={key} label={label} value={spec.palette[key] ?? spec.palette.accent} onChange={(hex) => update((s) => withPalette(s, { [key]: hex }))} />)}
                  </div>
                  {inkContrast < 4.5 && <p className="mt-3 rounded-xl border px-3.5 py-2.5 text-[13px]" role="status" style={{ color: "var(--color-champagne)", background: "rgba(216,195,160,0.08)", borderColor: "rgba(216,195,160,0.25)" }}>Text contrast is {inkContrast.toFixed(1)}:1. Aim for 4.5:1 or more so the card stays readable.</p>}
                </Group>
              </>
            )}

            {tab === "effect" && (
              <>
                <Group title="Background effect">
                  <Options<EffectId | "website"> label="Effect" value={showsSiteLook(spec) ? "website" : spec.background.effect} items={spec.siteLook ? [{ id: "website", label: "Website background" }, ...EFFECTS] : EFFECTS} onChange={(v) => update((s) => (v === "website" ? withSiteLook(s) : withEffect(s, v)))} render={(e) => {
                    if (e.id === "website") return (<><span className="mb-1 block h-10 overflow-hidden rounded-[8px] border border-white/12"><BackgroundPreview look={spec.siteLook!} still /></span><span className="tile-title">{e.label}</span><span className="tile-desc">{backgroundLabel(spec.siteLook!.background)}, with the colours that go with it.</span></>);
                    const def = EFFECTS.find((x) => x.id === e.id)!;
                    return (<><span className="tile-title flex items-center justify-between gap-2">{def.label}{def.animated && <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-champagne)]">Live</span>}</span><span className="tile-desc line-clamp-2">{def.description}</span></>);
                  }} />
                </Group>
                {spec.background.motion && (
                  <div className="mb-6 flex items-center justify-between gap-4">
                    <div><p className="text-[14.5px] font-medium">Moving background</p><p className="text-3 text-[12.5px]">{MOTION_FAMILIES[spec.background.motion.family].label}, from your website. The print version stays still.</p></div>
                    <Switch label="Moving background" checked={!spec.background.motion.off} onChange={(on) => update((s) => ({ ...s, background: { ...s.background, motion: { ...s.background.motion!, off: on ? undefined : true } } }))} />
                  </div>
                )}
                {!hiddenByMotion(spec.background).effect && <Group title="Intensity">
                  <div className="flex items-center gap-4">
                    <input type="range" className="range" min={0} max={1} step={0.01} value={spec.background.intensity} style={{ "--fill": `${spec.background.intensity * 100}%` } as React.CSSProperties} onChange={(e) => update((s) => ({ ...s, background: { ...s.background, intensity: Number(e.target.value) } }))} aria-label="Effect intensity" />
                    <span className="text-2 w-12 flex-none text-right text-[13.5px] tabular-nums">{Math.round(spec.background.intensity * 100)}%</span>
                  </div>
                </Group>}
                <Group title="Background image" hint={hiddenByMotion(spec.background).picture ? "Hidden while the background moves. Uploading a picture stops the movement." : spec.background.effect === "image" ? "Shown full-bleed with a scrim for legibility." : "Blended over the effect as a texture. Choose the Photo / Image effect to show it full-bleed."}>
                  <div className="flex items-center gap-3 rounded-2xl border border-white/8 bg-white/[0.03] p-2.5">
                    <div className="grid h-14 w-20 flex-none place-items-center overflow-hidden rounded-xl border border-white/10 bg-white/5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {imageUrl ? <img src={imageUrl} alt="" className="size-full object-cover" /> : uploading === "background" ? <Spinner /> : <IconUpload className="text-[var(--text-3)]" />}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" className="btn btn-sm !min-h-11" onClick={() => pickFile("background")}>{imageUrl ? "Replace" : "Upload Image"}</button>
                      {imageUrl && <button type="button" className="btn btn-sm btn-ghost !min-h-11" onClick={removePicture}>Remove</button>}
                    </div>
                  </div>
                  {imageUrl && spec.background.effect !== "image" && !hiddenByMotion(spec.background).pictureOpacity && (
                    <div className="mt-3 flex items-center gap-4">
                      <input type="range" className="range" min={0} max={1} step={0.01} value={spec.background.imageOpacity ?? 0} style={{ "--fill": `${(spec.background.imageOpacity ?? 0) * 100}%` } as React.CSSProperties} onChange={(e) => update((s) => ({ ...s, background: { ...s.background, imageOpacity: Number(e.target.value) } }))} aria-label="Image opacity" />
                      <span className="text-2 w-12 flex-none text-right text-[13.5px] tabular-nums">{Math.round((spec.background.imageOpacity ?? 0) * 100)}%</span>
                    </div>
                  )}
                </Group>
              </>
            )}

            {tab === "finish" && (
              <>
                <Group title="Animation" hint="How the card behaves when someone opens it."><Options label="Animation" value={spec.animation} items={ANIMATIONS} onChange={(v) => update((s) => ({ ...s, animation: v }))} /></Group>
                <Group title="Finish" hint="How the surface catches light as the card tilts."><Options label="Finish" value={spec.finish} items={FINISHES} onChange={(v) => update((s) => ({ ...s, finish: v }))} /></Group>
              </>
            )}

            {tab === "back" && (
              <>
                <div className="mb-6 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-[15px] font-semibold">Show a back side</h3>
                    <p className="text-3 mt-0.5 text-[12.5px]">People can flip the card to see it.</p>
                  </div>
                  <Switch label="Show a back side" checked={spec.back.enabled} onChange={(v) => { update((s) => ({ ...s, back: { ...s.back, enabled: v } })); setFlipped(v); }} />
                </div>
                {spec.back.enabled && (
                  <>
                    <Group title="Back style">
                      <Options label="Back style" value={spec.back.style} onChange={(v) => update((s) => ({ ...s, back: { ...s.back, style: v } }))} items={[
                        { id: "qr", label: "QR Code", description: "Scans straight to this card's link." },
                        { id: "logo", label: "Logo", description: "Your logo or initials, centred." },
                        { id: "text", label: "Text", description: "A line of your choosing." },
                        { id: "pattern", label: "Pattern", description: "Just the background, with a quiet monogram." },
                      ]} />
                    </Group>
                    {spec.back.style === "text" && <Field label="Back text"><textarea className="input" rows={2} maxLength={90} value={spec.back.text ?? ""} onChange={(e) => update((s) => ({ ...s, back: { ...s.back, text: e.target.value } }))} placeholder={c.tagline || "A line worth remembering"} /></Field>}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <ShareSheet card={card} open={sheet === "share"} onClose={() => setSheet(null)} />
      <PublishSheet key={sheet === "publish" ? "open" : "closed"} card={{ ...card, name }} open={sheet === "publish"} onClose={() => setSheet(null)} />
      <ConfirmSheet open={sheet === "delete"} onClose={() => setSheet(null)} onConfirm={remove} busy={busy} title="Delete this card?" body="Its link and QR code will stop working, and it will disappear from the holders of people who saved it. This can't be undone." confirmLabel="Delete Card" />
    </div>
  );
}

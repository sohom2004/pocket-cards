"use client";

import { useState } from "react";
import { ANIMATIONS, EFFECTS, FINISHES, FORMATS, LAYOUTS, PALETTES, TYPOGRAPHY } from "@/lib/catalog";
import { DEFAULT_SPEC } from "@/lib/defaults";
import type { CardSpec } from "@/lib/types";
import { Card3D, CardFit } from "@/components/card/Card3D";
import { CardRenderer } from "@/components/card/CardRenderer";
import { Segmented } from "@/components/ui";

/** Demo-only vivid and light palettes: cards can be any colour (only app chrome is restricted). */
const VIVID = [
  { id: "demo-cobalt", label: "Demo · Cobalt & Sun", mood: "vivid", background: "#0b2a8f", surface: "#1845d6", ink: "#f5f8ff", muted: "#b9c8f7", accent: "#ffd34d", accent2: "#5fd0ff" },
  { id: "demo-crimson", label: "Demo · Crimson", mood: "vivid", background: "#7a1024", surface: "#b3203c", ink: "#fff3ee", muted: "#f3c1bc", accent: "#ffd9a8", accent2: "#4d0916" },
  { id: "demo-emerald", label: "Demo · Emerald", mood: "vivid", background: "#0a5c43", surface: "#12855f", ink: "#f2fff8", muted: "#b5e3cf", accent: "#f6e27a", accent2: "#073b2c" },
  { id: "demo-tangerine", label: "Demo · Tangerine", mood: "vivid, light", background: "#ff8a2a", surface: "#ffb347", ink: "#2a1200", muted: "#6e3a0c", accent: "#5b1fd1", accent2: "#ffe2b8" },
  { id: "demo-white", label: "Demo · Paper White", mood: "light", background: "#ffffff", surface: "#f0f2f5", ink: "#111318", muted: "#5d6470", accent: "#e5342b", accent2: "#1f6feb" },
  { id: "demo-violet", label: "Demo · Violet Lime", mood: "vivid", background: "#5b21d6", surface: "#7c3aed", ink: "#fbf7ff", muted: "#d6c4fb", accent: "#c6f432", accent2: "#f472b6" },
] as const;
const ALL_PALETTES = [...PALETTES, ...VIVID];

const pal = (id: string) => {
  const p = ALL_PALETTES.find((x) => x.id === id)!;
  return { background: p.background, surface: p.surface, ink: p.ink, muted: p.muted, accent: p.accent, accent2: p.accent2 };
};
const make = (over: Partial<CardSpec>): CardSpec => ({ ...DEFAULT_SPEC, animation: "none", finish: "matte", ...over });

const MICROCHIP: CardSpec = make({
  format: "custom",
  palette: pal("slate-frost"),
  background: { effect: "circuit", intensity: 0.5 },
  layout: "centered",
  typography: "engineer",
  finish: "chamfer",
  customShape: {
    description: "Microchip with pins",
    path: "M70 40H819V70H889V110H819V160H889V200H819V250H889V290H819V340H889V380H819V438H889V468H819V468H70V438H0V398H70V340H0V300H70V250H0V210H70V160H0V120H70Z",
    artwork: '<rect x="110" y="80" width="669" height="348" rx="18" fill="none" stroke="#b9c7d0" stroke-opacity="0.35" stroke-width="3"/><circle cx="140" cy="110" r="10" fill="#b9c7d0" fill-opacity="0.6"/>',
  },
});

function Tile({ label, sub, children }: { label: string; sub?: string; children: React.ReactNode }) {
  return (
    <figure className="min-w-0">
      {children}
      <figcaption className="mt-3">
        <div className="text-[13.5px] font-semibold">{label}</div>
        {sub && <div className="text-3 mt-0.5 text-[12px] leading-snug">{sub}</div>}
      </figcaption>
    </figure>
  );
}

const Section = ({ title, children, cols = "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" }: { title: string; children: React.ReactNode; cols?: string }) => (
  <section className="mb-16">
    <h2 className="mb-6 text-[22px] font-semibold">{title}</h2>
    <div className={`grid gap-x-7 gap-y-9 ${cols}`}>{children}</div>
  </section>
);

export default function CatalogPage() {
  const [paletteId, setPaletteId] = useState<string>("obsidian-champagne");
  const [mode, setMode] = useState<"3d" | "flat">("3d");
  const palette = pal(paletteId);
  const show = (spec: CardSpec, aspect = "16 / 11") =>
    mode === "3d" ? (
      <CardFit spec={spec} aspect={aspect}><Card3D spec={spec} glow={false} flipOnClick /></CardFit>
    ) : (
      <CardFit spec={spec} aspect={aspect}><CardRenderer spec={spec} /></CardFit>
    );

  return (
    <main className="mx-auto w-full max-w-[1400px] px-5 py-10 sm:px-8">
      <p className="eyebrow mb-2">Developer showcase</p>
      <h1 className="text-[34px] font-semibold">Card catalog</h1>
      <p className="text-2 mt-2 max-w-[70ch] text-[15px]">Every format, effect, layout, typography set, finish and animation the renderer supports. Hover a card to tilt it; click to flip.</p>
      <div className="sticky top-3 z-20 my-8 flex flex-wrap items-center gap-3">
        <div className="glass flex flex-wrap items-center gap-3 rounded-full p-1.5 pl-4">
          <span className="text-2 text-[13px] font-medium">Palette</span>
          <select className="input !min-h-[38px] !w-auto !rounded-full !py-1 !text-[13.5px]" value={paletteId} onChange={(e) => setPaletteId(e.target.value)} aria-label="Palette">
            {ALL_PALETTES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <Segmented label="Render mode" value={mode} onChange={setMode} options={[{ value: "3d", label: "3D" }, { value: "flat", label: "Flat" }]} />
        </div>
      </div>

      <Section title={`Effects (${EFFECTS.length})`}>
        {EFFECTS.map((e) => (
          <Tile key={e.id} label={e.label} sub={`${e.id}${e.animated ? " · animated" : ""}`}>
            {show(make({ palette, background: { effect: e.id, intensity: 0.7 }, finish: "glass-edge", animation: "tilt" }))}
          </Tile>
        ))}
      </Section>

      <Section title="Halo × layouts">
        {LAYOUTS.map((l) => (
          <Tile key={l.id} label={l.label} sub="halo, no logo image">
            <div className="grid grid-cols-[1.6fr_1fr] items-center gap-4">
              {show(make({ palette, layout: l.id, background: { effect: "halo", intensity: 0.7 } }), "16 / 12")}
              {show(make({ palette, layout: l.id, orientation: "portrait", background: { effect: "halo", intensity: 0.7 } }), "10 / 12")}
            </div>
          </Tile>
        ))}
      </Section>

      <Section title={`Formats (${FORMATS.length}) — landscape and portrait`}>
        {FORMATS.map((f) => (
          <Tile key={f.id} label={f.label} sub={`${f.widthMm} × ${f.heightMm} mm · ${f.shape}`}>
            <div className="grid grid-cols-[1.6fr_1fr] items-center gap-4">
              {f.id === "custom" ? show(MICROCHIP, "16 / 12") : show(make({ palette, format: f.id, background: { effect: "mesh", intensity: 0.6 }, finish: "glass-edge" }), "16 / 12")}
              {f.id === "custom" ? <span /> : show(make({ palette, format: f.id, orientation: "portrait", background: { effect: "soft-gradient", intensity: 0.6 }, layout: "centered" }), "10 / 12")}
            </div>
          </Tile>
        ))}
      </Section>

      <Section title={`Layouts (${LAYOUTS.length})`}>
        {LAYOUTS.map((l) => (
          <Tile key={l.id} label={l.label} sub={l.description}>
            <div className="grid grid-cols-[1.6fr_1fr] items-center gap-4">
              {show(make({ palette, layout: l.id, background: { effect: "soft-gradient", intensity: 0.7 } }), "16 / 12")}
              {show(make({ palette, layout: l.id, orientation: "portrait", background: { effect: "soft-gradient", intensity: 0.7 } }), "10 / 12")}
            </div>
          </Tile>
        ))}
      </Section>

      <Section title="Layouts × small formats">
        {LAYOUTS.map((l) => (
          <Tile key={l.id} label={l.label} sub="slim · mini · pill · circle">
            <div className="grid grid-cols-2 items-center gap-3">
              {(["slim", "mini", "pill", "circle"] as const).map((f) => <div key={f}>{show(make({ palette, layout: l.id, format: f }), "16 / 9")}</div>)}
            </div>
          </Tile>
        ))}
      </Section>

      <Section title={`Typography (${TYPOGRAPHY.length})`}>
        {TYPOGRAPHY.map((t) => (
          <Tile key={t.id} label={t.label} sub={t.description}>
            {show(make({ palette, typography: t.id, background: { effect: "solid", intensity: 0.5 } }))}
          </Tile>
        ))}
      </Section>

      <Section title={`Finishes (${FINISHES.length})`}>
        {FINISHES.map((f) => (
          <Tile key={f.id} label={f.label} sub={f.description}>
            {show(make({ palette, finish: f.id, layout: "stacked", background: { effect: "soft-gradient", intensity: 0.6 }, animation: "tilt" }))}
          </Tile>
        ))}
      </Section>

      <Section title={`Animations (${ANIMATIONS.length})`}>
        {ANIMATIONS.map((a) => (
          <Tile key={a.id} label={a.label} sub={a.description}>
            <CardFit spec={DEFAULT_SPEC}><Card3D spec={make({ palette, animation: a.id, finish: "gloss", background: { effect: "frosted-layers", intensity: 0.6 } })} ambient={false} /></CardFit>
          </Tile>
        ))}
      </Section>

      <Section title="Palettes">
        {ALL_PALETTES.map((p) => (
          <Tile key={p.id} label={p.label} sub={p.mood}>
            {show(make({ palette: pal(p.id), typography: "editorial", background: { effect: "grain", intensity: 0.5 }, finish: "foil" }))}
          </Tile>
        ))}
      </Section>

      <Section title="Back styles">
        {(["qr", "logo", "text", "pattern"] as const).map((s) => (
          <Tile key={s} label={s}>
            <CardFit spec={DEFAULT_SPEC}><CardRenderer side="back" spec={make({ palette, back: { enabled: true, style: s, text: "Quiet design for loud ideas." }, background: { effect: "dot-matrix", intensity: 0.6 } })} /></CardFit>
          </Tile>
        ))}
      </Section>
    </main>
  );
}

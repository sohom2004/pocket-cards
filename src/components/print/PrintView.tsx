"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Card } from "@/lib/types";
import { getEffect } from "@/lib/catalog";
import { api, ApiError, errorMessage } from "@/lib/client/api";
import { printPage } from "@/lib/client/native";
import { CardRenderer } from "@/components/card/CardRenderer";
import { cardGeometry } from "@/components/card/shape";
import { Segmented, Switch } from "@/components/ui";
import { IconChevronLeft, IconPrint } from "@/components/icons";

const PAPER = { a4: { w: 210, h: 297, label: "A4" }, letter: { w: 215.9, h: 279.4, label: "Letter" } } as const;
const BLEED = 3;
const MM = 96 / 25.4;

function Marks({ w, h, m, off }: { w: number; h: number; m: number; off: number }) {
  // trim box sits at (m+off, m+off); marks live in the outer margin m
  const x0 = m + off, y0 = m + off, x1 = x0 + w, y1 = y0 + h;
  const len = m - 0.6;
  const a = m - 0.3; // inner end of each mark (just outside bleed)
  const W = w + 2 * (m + off), H = h + 2 * (m + off);
  const l: Array<[number, number, number, number]> = [
    [a - len, y0, a, y0], [x0, a - len, x0, a], [W - a, y0, W - a + len, y0], [x1, a - len, x1, a],
    [a - len, y1, a, y1], [x0, H - a, x0, H - a + len], [W - a, y1, W - a + len, y1], [x1, H - a, x1, H - a + len],
  ];
  return (
    <svg aria-hidden style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} viewBox={`0 0 ${W} ${H}`}>
      {l.map((p, i) => <line key={i} x1={p[0]} y1={p[1]} x2={p[2]} y2={p[3]} stroke="#000" strokeWidth={0.1} />)}
    </svg>
  );
}

function PrintCard({ card, side, bleed, marks, m }: { card: Card; side: "front" | "back"; bleed: number; marks: boolean; m: number }) {
  const g = cardGeometry(card.spec);
  return (
    <div style={{ position: "relative", width: `${g.wMm + 2 * (bleed + m)}mm`, height: `${g.hMm + 2 * (bleed + m)}mm`, flex: "none" }}>
      <div style={{ position: "absolute", left: `${m}mm`, top: `${m}mm`, width: `${g.wMm + 2 * bleed}mm` }}>
        <CardRenderer spec={card.spec} slug={card.slug} side={side} still shadow={false} bleedMm={bleed} />
      </div>
      {marks && m > 0 && <Marks w={g.wMm} h={g.hMm} m={m} off={bleed} />}
    </div>
  );
}

export function PrintView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [card, setCard] = useState<Card | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sides, setSides] = useState<"front" | "back" | "both">("front");
  const [mode, setMode] = useState<"single" | "sheet">("single");
  const [paper, setPaper] = useState<keyof typeof PAPER>("a4");
  const [marks, setMarks] = useState(true);
  const [bleedOn, setBleedOn] = useState(true);
  const [scale, setScale] = useState(1);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.cards.get(id).then(setCard).catch((e) => {
      if (e instanceof ApiError && e.unauthorized) router.replace(`/login?next=${encodeURIComponent(`/print/${id}`)}`);
      else setError(errorMessage(e));
    });
  }, [id, router]);

  const g = card ? cardGeometry(card.spec) : null;
  const rect = g ? g.shape === "rect" : true;
  const bleed = bleedOn && rect ? BLEED : 0;
  const hasBack = card ? card.spec.back?.enabled !== false : false;
  const sideList: Array<"front" | "back"> = sides === "both" && hasBack ? ["front", "back"] : sides === "back" && hasBack ? ["back"] : ["front"];

  // geometry
  let pageW = 0, pageH = 0, cols = 1, rows = 1, m = 0, count = 1;
  const pagePad = 8;
  if (g) {
    if (mode === "single") {
      m = marks ? 6 : 0;
      pageW = g.wMm + 2 * (bleed + m);
      pageH = g.hMm + 2 * (bleed + m);
    } else {
      m = marks ? 2.5 : 0;
      pageW = PAPER[paper].w;
      pageH = PAPER[paper].h;
      const cw = g.wMm + 2 * (bleed + m), ch = g.hMm + 2 * (bleed + m);
      cols = Math.max(1, Math.floor((pageW - pagePad * 2) / cw));
      rows = Math.max(1, Math.floor((pageH - pagePad * 2) / ch));
      count = Math.min(10, cols * rows);
      rows = Math.ceil(count / cols);
    }
  }

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el || !pageW) return;
    const fit = () => setScale(Math.min(1, (el.clientWidth - 8) / (pageW * MM), mode === "single" ? 2 : 1));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pageW, mode]);

  if (error)
    return (
      <main className="mx-auto flex min-h-dvh max-w-[460px] flex-col items-center justify-center px-6 text-center">
        <h1 className="text-[22px] font-semibold">This card can&rsquo;t be printed</h1>
        <p className="text-2 mt-2 text-[15px]">{error}</p>
        <Link href="/cards" className="btn mt-6">Back to My Cards</Link>
      </main>
    );
  if (!card || !g) return <main className="mx-auto max-w-[900px] px-6 pt-24"><div className="skeleton h-[420px] rounded-[26px]" /></main>;

  const animated = getEffect(card.spec.background.effect).animated || !["none", "tilt", "flip"].includes(card.spec.animation);

  return (
    <div className="min-h-dvh">
      <style>{`@page { size: ${pageW.toFixed(2)}mm ${pageH.toFixed(2)}mm; margin: 0; }
@media print { .print-zoom { zoom: 1 !important; } .print-page { box-shadow: none !important; margin: 0 !important; border-radius: 0 !important; break-after: page; } .print-page:last-child { break-after: auto; } .print-stage { padding: 0 !important; display: block !important; } }`}</style>

      <header className="no-print sticky top-0 z-30 px-4 pt-3 sm:px-6 sm:pt-4">
        <div className="glass mx-auto flex max-w-[1180px] flex-wrap items-center gap-x-4 gap-y-2 rounded-[26px] py-2 pl-2 pr-2.5">
          <Link href={`/cards/${id}`} className="btn btn-ghost btn-sm !min-h-11"><IconChevronLeft />Editor</Link>
          <h1 className="mr-auto truncate text-[16px] font-semibold">Print “{card.name}”</h1>
          <button type="button" className="btn btn-primary" onClick={printPage}><IconPrint />Print / Save as PDF</button>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1180px] gap-6 px-4 pb-16 pt-6 sm:px-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="no-print panel h-fit p-5 lg:sticky lg:top-[96px]" aria-label="Print options">
          <div className="flex flex-col gap-5">
            <div><span className="field-label">Sides</span><Segmented label="Sides" value={hasBack ? sides : "front"} onChange={setSides} options={hasBack ? [{ value: "front", label: "Front" }, { value: "back", label: "Back" }, { value: "both", label: "Both" }] : [{ value: "front", label: "Front" }]} /></div>
            <div><span className="field-label">Layout</span><Segmented label="Layout" value={mode} onChange={setMode} options={[{ value: "single", label: "Single Card" }, { value: "sheet", label: "Full Sheet" }]} /></div>
            {mode === "sheet" && <div><span className="field-label">Paper</span><Segmented label="Paper" value={paper} onChange={setPaper} options={[{ value: "a4", label: "A4" }, { value: "letter", label: "US Letter" }]} /></div>}
            <div className="flex items-center justify-between gap-4"><div><p className="text-[14.5px] font-medium">Crop marks</p><p className="text-3 text-[12.5px]">Thin guides showing where to cut.</p></div><Switch label="Crop marks" checked={marks} onChange={setMarks} /></div>
            <div className="flex items-center justify-between gap-4"><div><p className="text-[14.5px] font-medium">Bleed, {BLEED} mm</p><p className="text-3 text-[12.5px]">{rect ? "Extends the background past the cut line." : "Not available for shaped cards."}</p></div><Switch label="Bleed" checked={bleed > 0} onChange={setBleedOn} disabled={!rect} /></div>
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-y-2 border-t border-white/8 pt-4 text-[13px]">
            <dt className="text-3">Trim size</dt><dd className="text-right tabular-nums">{g.wMm} × {g.hMm} mm</dd>
            <dt className="text-3">Page size</dt><dd className="text-right tabular-nums">{pageW.toFixed(1)} × {pageH.toFixed(1)} mm</dd>
            {mode === "sheet" && (<><dt className="text-3">Cards per sheet</dt><dd className="text-right tabular-nums">{count}</dd></>)}
          </dl>
          <p className="text-3 mt-4 text-[12.5px] leading-relaxed">In the print dialog choose 100% scale (no “fit to page”) and turn on background graphics.{animated ? " Animated effects print as a still frame." : ""}</p>
        </aside>

        <div ref={stage} className="print-stage flex min-w-0 flex-col items-center gap-6">
          {sideList.map((side) => (
            <div key={side} className="print-zoom" style={{ zoom: scale }}>
              <div className="print-page relative overflow-hidden bg-white shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)]" style={{ width: `${pageW}mm`, height: `${pageH}mm`, borderRadius: 2 }}>
                {mode === "single" ? (
                  <PrintCard card={card} side={side} bleed={bleed} marks={marks} m={m} />
                ) : (
                  <div style={{ position: "absolute", inset: 0, display: "grid", placeContent: "center", gridTemplateColumns: `repeat(${cols}, max-content)`, direction: side === "back" ? "rtl" : "ltr" }}>
                    {Array.from({ length: count }, (_, i) => <div key={i} style={{ direction: "ltr" }}><PrintCard card={card} side={side} bleed={bleed} marks={marks} m={m} /></div>)}
                  </div>
                )}
              </div>
              <p className="no-print text-3 mt-2 text-center text-[12.5px]" style={{ zoom: 1 / scale }}>{side === "front" ? "Front" : "Back"}{mode === "sheet" ? ` · ${PAPER[paper].label}` : ""}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

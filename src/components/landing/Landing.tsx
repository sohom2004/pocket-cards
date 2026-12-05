"use client";

import Link from "next/link";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Card3D } from "@/components/card/Card3D";
import { CardRenderer } from "@/components/card/CardRenderer";
import { IconArrowRight, IconGallery, IconHolder, IconPrint, IconQr, IconWand, Logo } from "@/components/icons";
import { HERO_SPECS } from "./hero-specs";

const MATERIALS = [
  { label: "Sapphire", note: "Crystal depth with a diamond-cut chamfer" },
  { label: "Titanium", note: "Brushed metal, spot-gloss lettering" },
  { label: "Silk", note: "Flowing satin with foil initials" },
  { label: "Halo", note: "A soft ring of light behind the name" },
];

const FEATURES = [
  { icon: IconWand, title: "Designed from your brand", body: "Point it at your website or describe what you do. You get three finished directions to choose from, then fine-tune every detail." },
  { icon: IconQr, title: "Shared in one tap", body: "Every card has a link and a QR code. No app needed on the other side — it opens as a live, moving card." },
  { icon: IconHolder, title: "A holder that feels real", body: "Cards you collect slide into a holder you can flick through, with notes on where you met." },
  { icon: IconPrint, title: "Ready for paper", body: "Print at exact physical size with bleed and crop marks, single or ten to a sheet." },
  { icon: IconGallery, title: "A gallery of designs", body: "Start from a design someone published, or publish yours for others to use." },
];

export function Landing() {
  const [active, setActive] = useState(0);
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center px-4 pt-3 sm:px-6 sm:pt-4">
        <nav aria-label="Primary" className="glass pointer-events-auto flex h-[56px] w-full max-w-[1120px] items-center justify-between rounded-full pl-4 pr-2 sm:pl-5">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Pocket Cards home">
            <Logo />
            <span className="text-[15.5px] font-semibold tracking-tight">Pocket Cards</span>
          </Link>
          <div className="flex items-center gap-1.5">
            <Link href="/login" className="btn btn-ghost btn-sm !min-h-11">Sign In</Link>
            <Link href="/signup" className="btn btn-primary btn-sm !min-h-10">Get Started</Link>
          </div>
        </nav>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="mx-auto grid w-full max-w-[1120px] items-center gap-x-10 gap-y-12 px-5 pb-16 pt-[112px] sm:px-8 lg:min-h-[100dvh] lg:grid-cols-[1fr_1.05fr] lg:pb-24 lg:pt-28">
          <div className="text-center lg:text-left">
            <p className="eyebrow mb-5">Digital business cards</p>
            <h1 className="text-[44px] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-[60px] lg:text-[68px]">
              The card they&rsquo;ll
              <br />
              <span className="font-serif font-normal italic tracking-[-0.01em] text-[var(--color-champagne)]">actually</span> keep.
            </h1>
            <p className="text-2 mx-auto mt-6 max-w-[46ch] text-[17px] leading-relaxed lg:mx-0 lg:text-[18.5px]">
              Design a business card in glass, metal and light. Share it with a link or QR, and keep everyone you meet in one holder.
            </p>
            <div className="mt-9 flex flex-wrap justify-center gap-3 lg:justify-start">
              <Link href="/signup" className="btn btn-primary btn-lg">Create Your Card<IconArrowRight /></Link>
              <Link href="/login" className="btn btn-lg">Sign In</Link>
            </div>
            <p className="text-3 mt-5 text-[13px]">Free to start. Works offline without an AI key.</p>
          </div>

          <div className="relative mx-auto w-full max-w-[520px]">
            {/* cards waiting behind, for depth */}
            <div aria-hidden className="pointer-events-none absolute inset-x-[9%] -top-[9%] opacity-40" style={{ transform: "rotate(-5deg) scale(0.9)", filter: "brightness(0.55) blur(1.5px)" }}>
              <CardRenderer spec={HERO_SPECS[(active + 1) % HERO_SPECS.length]} still />
            </div>
            <div aria-hidden className="pointer-events-none absolute inset-x-[5%] -top-[4.5%] opacity-60" style={{ transform: "rotate(3deg) scale(0.95)", filter: "brightness(0.65) blur(0.6px)" }}>
              <CardRenderer spec={HERO_SPECS[(active + 2) % HERO_SPECS.length]} still />
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={active} initial={{ opacity: 0, y: 26, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -18, scale: 0.98 }} transition={{ type: "spring", stiffness: 260, damping: 28 }}>
                <Card3D spec={HERO_SPECS[active]} flipOnClick />
              </motion.div>
            </AnimatePresence>

            <div className="mt-10 flex flex-col items-center gap-3">
              <div role="radiogroup" aria-label="Card material" className="segmented">
                {MATERIALS.map((m, i) => (
                  <button key={m.label} type="button" role="radio" aria-checked={i === active} onClick={() => setActive(i)}>
                    {i === active && <motion.span layoutId="hero-seg" className="seg-thumb" transition={{ type: "spring", stiffness: 480, damping: 38 }} />}
                    <span>{m.label}</span>
                  </button>
                ))}
              </div>
              <p className="text-3 text-center text-[13px]" aria-live="polite">{MATERIALS[active].note}. Move across the card; tap to flip.</p>
            </div>
          </div>
        </section>

        {/* Value */}
        <section className="mx-auto w-full max-w-[1120px] px-5 pb-24 sm:px-8" aria-labelledby="why">
          <h2 id="why" className="max-w-[18ch] text-[32px] font-semibold leading-[1.08] sm:text-[42px]">Everything a paper card does. And what it can&rsquo;t.</h2>
          <div className="mt-10 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-6">
            {FEATURES.map((f, i) => (
              <article key={f.title} className={`panel p-6 sm:p-7 ${i < 2 ? "lg:col-span-3" : "lg:col-span-2"}`}>
                <div className="mb-5 grid size-11 place-items-center rounded-[14px] border border-white/10 bg-white/5 text-[var(--color-champagne)]"><f.icon size={21} /></div>
                <h3 className="text-[18.5px] font-semibold">{f.title}</h3>
                <p className="text-2 mt-2 text-[15px] leading-relaxed">{f.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Closing */}
        <section className="mx-auto w-full max-w-[1120px] px-5 pb-24 sm:px-8">
          <div className="panel relative overflow-hidden px-6 py-14 text-center sm:px-10 sm:py-20" style={{ background: "radial-gradient(80% 120% at 50% 0%, rgba(216,195,160,0.12), transparent 60%), linear-gradient(180deg, rgba(255,255,255,0.045), rgba(255,255,255,0.015))" }}>
            <h2 className="mx-auto max-w-[16ch] text-[34px] font-semibold leading-[1.06] sm:text-[46px]">Make the first impression move.</h2>
            <p className="text-2 mx-auto mt-4 max-w-[44ch] text-[16.5px] leading-relaxed">Your first card takes about two minutes.</p>
            <Link href="/signup" className="btn btn-primary btn-lg mt-8">Create Your Card<IconArrowRight /></Link>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex w-full max-w-[1120px] flex-wrap items-center justify-between gap-3 border-t border-white/8 px-5 py-7 text-[13px] sm:px-8">
        <span className="text-3">Pocket Cards</span>
        <span className="text-3">Cards that move. People you remember.</span>
      </footer>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Card3D } from "@/components/card/Card3D";
import { CardRenderer } from "@/components/card/CardRenderer";
import { IconArrowRight, IconGallery, IconHolder, IconLink, IconPhoneDown, IconPrint, IconQr, IconShare, IconTilt, IconWand, Logo } from "@/components/icons";
import { ANDROID_APP_ON_PLAY, ANDROID_APP_URL } from "@/lib/client/app-links";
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

const APP_FEATURES = [
  { icon: IconHolder, title: "Your holder in your pocket", body: "Everyone you\u2019ve met, one tap from the home screen." },
  { icon: IconTilt, title: "Cards that tilt with your phone", body: "Tip the phone and light travels across the foil, glass and metal." },
  { icon: IconShare, title: "The share sheet you already use", body: "Send your card to any chat, mail or notes app on the phone." },
  { icon: IconLink, title: "Card links open in the app", body: "Tap a Pocket Cards link and the card opens directly, ready to add." },
];

/** Says where the button really goes: the Play listing, or an APK file served by this site. */
const APP_CTA = ANDROID_APP_ON_PLAY ? "Get It on Google Play" : "Download for Android";
const APP_NOTE = ANDROID_APP_ON_PLAY
  ? "Free on Google Play. Android 7 or later."
  : "A direct APK download from this site, not a store listing. Android 7 or later; your phone will ask you to allow the install.";

/**
 * Link to the Android app. Everything that offers the app carries `web-only`, which CSS hides
 * inside the app itself (html[data-native]) so the markup is the same on server and client.
 */
function AppLink({ className, children }: { className: string; children: React.ReactNode }) {
  return ANDROID_APP_ON_PLAY ? (
    <a className={className} href={ANDROID_APP_URL} target="_blank" rel="noopener noreferrer">{children}</a>
  ) : (
    <a className={className} href={ANDROID_APP_URL} download>{children}</a>
  );
}

/** A small phone showing the holder, drawn in CSS around a real (still) card. */
function PhoneMock() {
  return (
    <div aria-hidden className="relative mx-auto w-[236px] max-w-full" style={{ transform: "rotate(-5deg)" }}>
      <div className="relative rounded-[38px] border border-white/14 bg-[#09090b] p-[9px]" style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,0.14), 0 40px 70px -34px rgba(0,0,0,0.95), 0 0 0 1px rgba(0,0,0,0.6)" }}>
        <div className="relative overflow-hidden rounded-[30px] border border-white/6" style={{ aspectRatio: "9 / 18.4", background: "radial-gradient(120% 60% at 20% 0%, rgba(216,195,160,0.11), transparent 60%), #050506" }}>
          <span className="absolute left-1/2 top-[9px] h-[5px] w-[44px] -translate-x-1/2 rounded-full bg-white/10" />
          <div className="px-[15px] pt-[34px]">
            <span className="block h-[5px] w-[52px] rounded-full" style={{ background: "rgba(216,195,160,0.55)" }} />
            <span className="mt-[7px] block h-[9px] w-[104px] rounded-full bg-white/75" />
          </div>
          {/* the holder: back wall, two waiting cards, the front card, the lip */}
          <div className="absolute inset-x-[13px] top-[37%] h-[31%] rounded-[16px] border border-white/7" style={{ background: "linear-gradient(180deg,#17171a,#0c0c0e 70%)" }} />
          <div className="absolute inset-x-[30px] top-[22.5%] opacity-50" style={{ transform: "rotate(4deg) translateX(14px) scale(0.92)", filter: "brightness(0.6)" }}>
            <CardRenderer spec={HERO_SPECS[0]} still shadow={false} />
          </div>
          <div className="absolute inset-x-[24px] top-[24%]" style={{ transform: "rotate(-2deg)" }}>
            <CardRenderer spec={HERO_SPECS[2]} still shadow={false} />
          </div>
          <div className="absolute inset-x-[13px] top-[50%] h-[18%] rounded-b-[16px] rounded-t-[8px] border border-white/10" style={{ background: "linear-gradient(180deg, rgba(38,38,42,0.94), rgba(14,14,16,0.98))", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.2)" }}>
            <span className="absolute inset-[5px] rounded-b-[11px] rounded-t-[4px] border border-dashed border-white/10" />
          </div>
          <div className="absolute inset-x-0 top-[73%] flex flex-col items-center gap-[6px]">
            <span className="block h-[7px] w-[78px] rounded-full bg-white/70" />
            <span className="block h-[5px] w-[54px] rounded-full bg-white/25" />
          </div>
          <div className="absolute inset-x-[11px] bottom-[10px] flex h-[34px] items-center justify-around rounded-[15px] border border-white/10 bg-white/[0.07]">
            {[0, 1, 2, 3].map((i) => <span key={i} className="block size-[13px] rounded-[4px]" style={{ background: i === 0 ? "rgba(216,195,160,0.9)" : "rgba(255,255,255,0.22)" }} />)}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Landing() {
  const [active, setActive] = useState(0);
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="landing-header pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center px-4 pt-3 sm:px-6 sm:pt-4">
        <nav aria-label="Primary" className="glass pointer-events-auto flex h-[56px] w-full max-w-[1120px] items-center justify-between rounded-full pl-4 pr-2 sm:pl-5">
          <Link href="/" className="flex min-h-11 items-center gap-2.5" aria-label="Pocket Cards home">
            <Logo />
            <span className="whitespace-nowrap text-[15.5px] font-semibold tracking-tight">Pocket Cards</span>
          </Link>
          <div className="flex flex-none items-center gap-1 sm:gap-1.5">
            <Link href="/login" className="btn btn-ghost btn-sm !min-h-11 max-[359px]:hidden">Sign In</Link>
            <Link href="/signup" className="btn btn-primary btn-sm !min-h-11 sm:!min-h-10">Get Started</Link>
          </div>
        </nav>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="landing-hero mx-auto grid w-full max-w-[1120px] items-center gap-x-10 gap-y-12 px-5 pb-16 pt-[112px] sm:px-8 lg:min-h-[100dvh] lg:grid-cols-[1fr_1.05fr] lg:pb-24 lg:pt-28">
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
            <div className="web-only mt-3 flex justify-center lg:justify-start">
              <AppLink className="btn btn-ghost !pl-3.5 !pr-4 lg:-ml-3.5"><IconPhoneDown />{APP_CTA}</AppLink>
            </div>
            <p className="text-3 mt-4 text-[13px]">Free to start. Works offline without an AI key.</p>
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
        <section className="web-only mx-auto w-full max-w-[1120px] px-5 pb-24 sm:px-8" aria-labelledby="why">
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

        {/* Android app */}
        <section id="android" className="web-only mx-auto w-full max-w-[1120px] scroll-mt-24 px-5 pb-24 sm:px-8" aria-labelledby="android-title">
          <div className="panel grid items-center gap-x-8 gap-y-10 overflow-hidden p-6 sm:p-10 lg:grid-cols-[1.15fr_0.85fr] lg:p-12" style={{ background: "radial-gradient(70% 90% at 100% 50%, rgba(185,168,186,0.09), transparent 62%), linear-gradient(180deg, rgba(255,255,255,0.045), rgba(255,255,255,0.02))" }}>
            <div>
              <p className="eyebrow mb-3">Android app</p>
              <h2 id="android-title" className="max-w-[16ch] text-[32px] font-semibold leading-[1.08] sm:text-[42px]">Your holder, in your pocket.</h2>
              <p className="text-2 mt-4 max-w-[46ch] text-[16.5px] leading-relaxed">Everything on the site, plus what only a phone can do.</p>
              <ul className="mt-7 grid gap-x-6 gap-y-5 sm:grid-cols-2">
                {APP_FEATURES.map((f) => (
                  <li key={f.title} className="flex gap-3.5">
                    <span className="grid size-10 flex-none place-items-center rounded-[13px] border border-white/10 bg-white/5 text-[var(--color-champagne)]"><f.icon size={20} /></span>
                    <span className="min-w-0">
                      <span className="block text-[15.5px] font-semibold">{f.title}</span>
                      <span className="text-2 mt-0.5 block text-[14px] leading-relaxed">{f.body}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-8 flex flex-col items-start gap-3">
                <AppLink className="btn btn-primary btn-lg max-[359px]:!px-5"><IconPhoneDown />{APP_CTA}</AppLink>
                <p className="text-3 max-w-[52ch] text-[13px] leading-relaxed">{APP_NOTE}</p>
              </div>
            </div>
            <PhoneMock />
          </div>
        </section>

        {/* Closing */}
        <section className="web-only mx-auto w-full max-w-[1120px] px-5 pb-24 sm:px-8">
          <div className="panel relative overflow-hidden px-6 py-14 text-center sm:px-10 sm:py-20" style={{ background: "radial-gradient(80% 120% at 50% 0%, rgba(216,195,160,0.12), transparent 60%), linear-gradient(180deg, rgba(255,255,255,0.045), rgba(255,255,255,0.015))" }}>
            <h2 className="mx-auto max-w-[16ch] text-[34px] font-semibold leading-[1.06] sm:text-[46px]">Make the first impression move.</h2>
            <p className="text-2 mx-auto mt-4 max-w-[44ch] text-[16.5px] leading-relaxed">Your first card takes about two minutes.</p>
            <Link href="/signup" className="btn btn-primary btn-lg mt-8">Create Your Card<IconArrowRight /></Link>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex w-full max-w-[1120px] flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-white/8 px-5 py-4 text-[13px] sm:px-8">
        <span className="text-3 web-only">Pocket Cards</span>
        <nav aria-label="Footer" className="text-2 -mx-2 flex flex-wrap items-center sm:order-last">
          <a href="#android" className="web-only inline-flex min-h-11 items-center px-2 hover:text-[var(--text-1)]">Android App</a>
          <Link href="/privacy" className="inline-flex min-h-11 items-center px-2 hover:text-[var(--text-1)]">Privacy</Link>
          <Link href="/terms" className="inline-flex min-h-11 items-center px-2 hover:text-[var(--text-1)]">Terms</Link>
        </nav>
        <span className="text-3 web-only">Cards that move. People you remember.</span>
      </footer>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import type { Card } from "@/lib/types";
import { withScheme } from "@/lib/client/url";
import { api, ApiError, errorMessage } from "@/lib/client/api";
import { haptic } from "@/lib/client/native";
import { useSession, useToast } from "@/components/providers";
import { Card3D, CardFit } from "@/components/card/Card3D";
import { ShareSheet } from "@/components/cards/ShareSheet";
import { ReportSheet } from "@/components/ReportSheet";
import { Spinner } from "@/components/ui";
import { IconCheck, IconContact, IconEdit, IconExternal, IconFlip, IconGlobe, IconHolder, IconLink, IconMail, IconPhone, IconQr, Logo } from "@/components/icons";

function AutoAdd({ onAdd, ready }: { onAdd: () => void; ready: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  const done = useRef(false);
  useEffect(() => {
    if (params.get("add") === "1" && ready && !done.current) {
      done.current = true;
      onAdd();
      router.replace(window.location.pathname, { scroll: false });
    }
  }, [params, ready, onAdd, router]);
  return null;
}

export function PublicCard({ card, owner }: { card: Card; owner: { name: string; handle: string } }) {
  const router = useRouter();
  const toast = useToast();
  const { user } = useSession();
  const [flipped, setFlipped] = useState(false);
  const [inHolder, setInHolder] = useState(false);
  const [adding, setAdding] = useState(false);
  const [share, setShare] = useState(false);
  const [report, setReport] = useState(false);
  const c = card.spec.content;
  const mine = !!user && user.id === card.ownerId;
  const hasBack = card.spec.back?.enabled !== false;

  useEffect(() => {
    if (!user) return;
    api.share.get(card.slug).then((s) => setInHolder(s.inHolder)).catch(() => {});
  }, [user, card.slug]);

  const add = useCallback(async () => {
    if (user === null) return router.push(`/login?next=${encodeURIComponent(`/c/${card.slug}?add=1`)}`);
    if (!user) return;
    setAdding(true);
    try {
      await api.holder.add({ slug: card.slug });
      setInHolder(true);
      haptic("success");
      toast(`${c.name}'s card is in your holder`, "success");
    } catch (e) {
      if (e instanceof ApiError && e.code === "holder_full") toast("Your holder is full. Add another holder first.", "danger");
      else toast(errorMessage(e), "danger");
    } finally {
      setAdding(false);
    }
  }, [user, router, card.slug, c.name, toast]);

  const links: Array<{ icon: React.ReactNode; label: string; value: string; href: string }> = [];
  if (c.email) links.push({ icon: <IconMail />, label: "Email", value: c.email, href: `mailto:${c.email}` });
  if (c.phone) links.push({ icon: <IconPhone />, label: "Phone", value: c.phone, href: `tel:${c.phone.replace(/[^+\d]/g, "")}` });
  if (c.website) links.push({ icon: <IconGlobe />, label: "Website", value: c.website.replace(/^https?:\/\//, ""), href: withScheme(c.website) });
  for (const s of c.socials ?? []) if (s.url) links.push({ icon: <IconLink />, label: s.label || (s.platform === "x" ? "X" : s.platform.charAt(0).toUpperCase() + s.platform.slice(1)), value: s.url.replace(/^https?:\/\/(www\.)?/, ""), href: withScheme(s.url) });

  return (
    <div className="flex min-h-dvh flex-col">
      <Suspense fallback={null}><AutoAdd onAdd={add} ready={!!user && !mine} /></Suspense>
      <header className="mx-auto flex w-full max-w-[1080px] items-center justify-between px-5 pt-5 sm:px-8">
        <Link href="/" className="flex min-h-11 items-center gap-2.5" aria-label="Pocket Cards home">
          <Logo />
          <span className="text-[15px] font-semibold tracking-tight">Pocket Cards</span>
        </Link>
        {user ? <Link href="/holder" className="btn btn-sm !min-h-11"><IconHolder />My Holder</Link> : user === null ? <Link href="/signup" className="btn btn-sm !min-h-11">Get Your Own</Link> : null}
      </header>

      <main className="mx-auto grid w-full max-w-[1080px] flex-1 items-center gap-x-14 gap-y-10 px-5 pb-16 pt-8 sm:px-8 lg:grid-cols-[1.15fr_0.85fr] lg:pb-24">
        <motion.div initial={{ opacity: 0, y: 30, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: "spring", stiffness: 170, damping: 24 }} className="mx-auto w-full max-w-[560px]">
          <CardFit spec={card.spec} aspect={null} className="h-[min(46dvh,380px)] w-full lg:h-[440px]">
            <Card3D spec={card.spec} slug={card.slug} flipped={flipped} onFlippedChange={setFlipped} flipOnClick />
          </CardFit>
          {hasBack && (
            <div className="mt-6 flex justify-center">
              <button type="button" className="btn btn-sm btn-ghost !min-h-11" onClick={() => setFlipped((f) => !f)} aria-pressed={flipped}><IconFlip />{flipped ? "Show Front" : "Flip Card"}</button>
            </div>
          )}
        </motion.div>

        <motion.section initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 200, damping: 26, delay: 0.12 }} className="mx-auto w-full max-w-[440px]" aria-label="Contact details">
          <h1 className="text-[34px] font-semibold leading-[1.05] sm:text-[40px]">{c.name}</h1>
          {(c.title || c.company) && <p className="text-2 mt-2 text-[17px]">{[c.title, c.company].filter(Boolean).join(" · ")}</p>}
          {c.tagline && <p className="text-3 mt-3 font-serif text-[19px] italic leading-snug">{c.tagline}</p>}

          <div className="mt-7 flex flex-col gap-2.5">
            {mine ? (
              <>
                <Link href={`/cards/${card.id}`} className="btn btn-primary btn-lg"><IconEdit />Edit This Card</Link>
                <button type="button" className="btn btn-lg" onClick={() => setShare(true)}><IconQr />Share Link or QR</button>
              </>
            ) : (
              <>
                {inHolder ? (
                  <Link href="/holder" className="btn btn-lg" style={{ color: "var(--color-sage)" }}><IconCheck />In Your Holder</Link>
                ) : (
                  <button type="button" className="btn btn-primary btn-lg" onClick={add} disabled={adding || user === undefined}>
                    {adding ? <Spinner /> : <IconHolder />}Add to My Holder
                  </button>
                )}
                <a className="btn btn-lg" href={api.share.vcardUrl(card.slug)} download><IconContact />Save Contact</a>
              </>
            )}
          </div>
          {!mine && user === null && <p className="text-3 mt-3 text-center text-[12.5px]">Adding to a holder needs a free account. Saving the contact doesn&rsquo;t.</p>}
          {mine && <a className="text-2 mt-2 inline-flex min-h-11 items-center gap-1.5 text-[13.5px] hover:text-[var(--text-1)]" href={api.share.vcardUrl(card.slug)} download><IconContact size={16} />Download vCard</a>}

          {links.length > 0 && (
            <ul className="panel mt-6 overflow-hidden !rounded-[20px]">
              {links.map((l, i) => (
                <li key={i} className={i ? "border-t border-white/8" : ""}>
                  <a href={l.href} target={l.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="flex min-h-[58px] items-center gap-3.5 px-4 py-2 transition-colors hover:bg-white/5">
                    <span className="grid size-9 flex-none place-items-center rounded-full bg-white/6 text-[var(--text-2)] [&_svg]:size-[18px]">{l.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="text-3 block text-[11.5px] font-medium">{l.label}</span>
                      <span className="block truncate text-[15px]">{l.value}</span>
                    </span>
                    <IconExternal size={15} className="flex-none text-white/30" />
                  </a>
                </li>
              ))}
            </ul>
          )}
          <p className="text-3 mt-5 flex flex-wrap items-center justify-between gap-x-4 text-[12.5px]">
            <span>Shared by @{owner.handle}</span>
            {!mine && <button type="button" className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-[var(--text-1)]" onClick={() => setReport(true)}>Report this card</button>}
          </p>
        </motion.section>
      </main>
      <ShareSheet card={card} open={share} onClose={() => setShare(false)} />
      <ReportSheet open={report} onClose={() => setReport(false)} kind="card" target={card.slug} what="this card" />
    </div>
  );
}

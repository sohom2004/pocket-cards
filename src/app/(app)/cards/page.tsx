"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Card } from "@/lib/types";
import { api, errorMessage } from "@/lib/client/api";
import { CardThumb } from "@/components/card/CardThumb";
import { ShareSheet } from "@/components/cards/ShareSheet";
import { EmptyState, PageHeader } from "@/components/ui";
import { IconEdit, IconPlus, IconPrint, IconShare, IconSparkle, IconStarFill } from "@/components/icons";

export default function CardsPage() {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [share, setShare] = useState<Card | null>(null);

  const load = useCallback(() => {
    api.cards.list().then((c) => { setCards(c); setError(null); }).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  return (
    <div>
      <PageHeader eyebrow="My Cards" title="Your cards" subtitle="Design, share and print. Your primary card is the one people see first." actions={<Link href="/cards/new" className="btn btn-primary"><IconSparkle />New Card</Link>} />

      {error && !cards && (
        <div className="panel mx-auto max-w-[460px] p-8 text-center">
          <p className="text-[17px] font-semibold">Couldn&rsquo;t load your cards</p>
          <p className="text-2 mt-1.5 text-[14.5px]">{error}</p>
          <button type="button" className="btn mt-5" onClick={load}>Try Again</button>
        </div>
      )}

      {!cards && !error && (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[280px] rounded-[22px]" />)}</div>
      )}

      {cards && cards.length === 0 && (
        <EmptyState icon={<IconSparkle size={26} />} title="Make your first card" body="Tell us about your business, or paste your website, and get three finished designs to choose from." actions={<><Link href="/cards/new" className="btn btn-primary"><IconSparkle />Create a Card</Link><Link href="/gallery" className="btn">Start From the Gallery</Link></>} />
      )}

      {cards && cards.length > 0 && (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => (
            <li key={card.id} className="panel cv-auto group flex flex-col overflow-hidden">
              <Link href={`/cards/${card.id}`} className="block rounded-t-[22px] px-7 pb-3 pt-7 transition-transform duration-500 ease-[var(--ease-spring)] hover:-translate-y-1" aria-label={`Edit ${card.name}`}>
                <CardThumb spec={card.spec} slug={card.slug} />
              </Link>
              <div className="flex items-start justify-between gap-3 px-5 pt-2">
                <div className="min-w-0">
                  <p className="truncate text-[15.5px] font-semibold">{card.name}</p>
                  <p className="text-3 mt-0.5 truncate text-[12.5px]">Edited {new Date(card.updatedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</p>
                </div>
                {card.primary && <span className="chip chip-champagne flex-none"><IconStarFill size={12} />Primary</span>}
              </div>
              <div className="mt-4 grid grid-cols-3 gap-px border-t border-white/8 bg-white/8">
                <Link href={`/cards/${card.id}`} className="flex min-h-12 items-center justify-center gap-2 bg-[#0e0e10] text-[13.5px] font-medium text-[var(--text-2)] transition-colors hover:bg-[#161618] hover:text-[var(--text-1)]"><IconEdit size={16} />Edit</Link>
                <button type="button" onClick={() => setShare(card)} className="flex min-h-12 cursor-pointer items-center justify-center gap-2 bg-[#0e0e10] text-[13.5px] font-medium text-[var(--text-2)] transition-colors hover:bg-[#161618] hover:text-[var(--text-1)]"><IconShare size={16} />Share</button>
                <Link href={`/print/${card.id}`} className="flex min-h-12 items-center justify-center gap-2 bg-[#0e0e10] text-[13.5px] font-medium text-[var(--text-2)] transition-colors hover:bg-[#161618] hover:text-[var(--text-1)]"><IconPrint size={16} />Print</Link>
              </div>
            </li>
          ))}
          <li>
            <Link href="/cards/new" className="flex h-full min-h-[260px] flex-col items-center justify-center gap-3 rounded-[22px] border border-dashed border-white/15 text-[var(--text-2)] transition-colors hover:border-[rgba(216,195,160,0.5)] hover:text-[var(--text-1)]">
              <span className="grid size-12 place-items-center rounded-full border border-white/12 bg-white/5"><IconPlus /></span>
              <span className="text-[14.5px] font-medium">New Card</span>
            </Link>
          </li>
        </ul>
      )}

      {share && <ShareSheet card={share} open onClose={() => setShare(null)} />}
    </div>
  );
}

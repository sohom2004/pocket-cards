"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { PublishedDesign } from "@/lib/types";
import { getEffect, getFormat, getTypography } from "@/lib/catalog";
import { api, errorMessage } from "@/lib/client/api";
import { useSession, useToast } from "@/components/providers";
import { Card3D, CardFit } from "@/components/card/Card3D";
import { CardThumb } from "@/components/card/CardThumb";
import { ConfirmSheet, EmptyState, PageHeader, Sheet, Spinner } from "@/components/ui";
import { ReportSheet } from "@/components/ReportSheet";
import { IconCheck, IconGallery, IconGem, IconSearch, IconTrash } from "@/components/icons";

export default function GalleryPage() {
  const router = useRouter();
  const toast = useToast();
  const { user } = useSession();
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [designs, setDesigns] = useState<PublishedDesign[] | null>(null);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PublishedDesign | null>(null);
  const [using, setUsing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reporting, setReporting] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setQuery(q.trim()), 260);
    return () => window.clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let alive = true;
    api.gallery.list({ q: query || undefined, tag: tag ?? undefined }).then((d) => {
      if (!alive) return;
      setDesigns(d);
      setError(null);
      if (!query && !tag) setAllTags([...new Set(d.flatMap((x) => x.tags))].slice(0, 14));
    }).catch((e) => alive && setError(errorMessage(e)));
    return () => { alive = false; };
  }, [query, tag]);

  const tags = useMemo(() => (tag && !allTags.includes(tag) ? [tag, ...allTags] : allTags), [allTags, tag]);
  const locked = !!preview?.premium && !user?.premium;

  const use = async () => {
    if (!preview) return;
    setUsing(true);
    try {
      const card = await api.gallery.use(preview.id);
      toast("Design added to your cards", "success");
      router.push(`/cards/${card.id}`);
    } catch (e) {
      toast(errorMessage(e), "danger");
      setUsing(false);
    }
  };
  const remove = async () => {
    if (!preview) return;
    setUsing(true);
    try {
      await api.gallery.remove(preview.id);
      setDesigns((d) => d?.filter((x) => x.id !== preview.id) ?? d);
      toast("Removed from the gallery");
      setConfirmDelete(false);
      setPreview(null);
    } catch (e) {
      toast(errorMessage(e), "danger");
    } finally {
      setUsing(false);
    }
  };

  return (
    <div>
      <PageHeader eyebrow="Gallery" title="Designs to start from" subtitle="Published by the community. Use one and it becomes your card, with your details filled in." />

      <div className="mb-7 flex flex-col gap-3">
        <div className="relative max-w-[460px]">
          <IconSearch size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-3)]" />
          <input type="search" className="input !rounded-full !pl-11" placeholder="Search designs" aria-label="Search designs" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {tags.length > 0 && (
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5 no-scrollbar sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Filter by tag">
            <button type="button" className="chip flex-none" aria-pressed={tag === null} onClick={() => setTag(null)}>All</button>
            {tags.map((t) => <button key={t} type="button" className="chip flex-none" aria-pressed={tag === t} onClick={() => setTag(tag === t ? null : t)}>{t}</button>)}
          </div>
        )}
      </div>

      {error && !designs && <div className="panel mx-auto max-w-[460px] p-8 text-center"><p className="text-[17px] font-semibold">Couldn&rsquo;t load the gallery</p><p className="text-2 mt-1.5 text-[14.5px]">{error}</p></div>}
      {!designs && !error && <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton h-[270px] rounded-[22px]" />)}</div>}

      {designs && designs.length === 0 && (
        query || tag
          ? <EmptyState icon={<IconSearch size={24} />} title="No designs match" body="Try a different word, or clear the tag filter." actions={<button type="button" className="btn" onClick={() => { setQ(""); setTag(null); }}>Clear Filters</button>} />
          : <EmptyState icon={<IconGallery size={24} />} title="The gallery is waiting for its first design" body="Open one of your cards and choose Publish to share its design. Your contact details are never included." />
      )}

      {designs && designs.length > 0 && (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {designs.map((d) => (
            <li key={d.id} className="cv-auto">
              <button type="button" onClick={() => setPreview(d)} className="panel group block w-full cursor-pointer overflow-hidden text-left transition-[border-color] hover:border-white/20" aria-label={`Preview ${d.name} by ${d.author.name}`}>
                <div className="px-7 pb-2 pt-7 transition-transform duration-500 ease-[var(--ease-spring)] group-hover:-translate-y-1"><CardThumb spec={d.spec} /></div>
                <div className="flex items-start justify-between gap-3 px-5 pb-5 pt-3">
                  <div className="min-w-0">
                    <p className="truncate text-[15.5px] font-semibold">{d.name}</p>
                    <p className="text-3 mt-0.5 truncate text-[12.5px]">by {d.author.name} · {d.uses} {d.uses === 1 ? "use" : "uses"}</p>
                  </div>
                  {d.premium && <span className="chip chip-champagne flex-none"><IconGem size={12} />Premium</span>}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      <Sheet
        open={!!preview}
        onClose={() => setPreview(null)}
        title={preview?.name ?? "Design"}
        size="lg"
        footer={preview && (
          <>
            {user?.id === preview.authorId && <button type="button" className="btn btn-danger mr-auto" onClick={() => setConfirmDelete(true)}><IconTrash />Unpublish</button>}
            <button type="button" className="btn" onClick={() => setPreview(null)}>Close</button>
            <button type="button" className="btn btn-primary" onClick={use} disabled={using || locked}>{using ? <Spinner /> : <IconCheck />}Use This Design</button>
          </>
        )}
      >
        {preview && (
          <div>
            <div className="mx-auto max-w-[460px] py-6"><CardFit spec={preview.spec} aspect="16 / 11"><Card3D spec={preview.spec} flipOnClick /></CardFit></div>
            <p className="text-3 text-[13px]">by {preview.author.name} (@{preview.author.handle}) · used {preview.uses} {preview.uses === 1 ? "time" : "times"}</p>
            {preview.description && <p className="text-2 mt-2 text-[15px] leading-relaxed">{preview.description}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <span className="chip">{getFormat(preview.spec.format).label}</span>
              <span className="chip">{getEffect(preview.spec.background.effect).label}</span>
              <span className="chip">{getTypography(preview.spec.typography).label} type</span>
              {preview.tags.map((t) => <span key={t} className="chip">#{t}</span>)}
            </div>
            {locked && <p className="mt-4 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-[13.5px]" style={{ color: "var(--color-champagne)", background: "rgba(216,195,160,0.08)", borderColor: "rgba(216,195,160,0.25)" }}><IconGem size={16} />This design uses a custom shape. Turn on Premium in Settings to use it.</p>}
            <p className="text-3 mt-4 text-[12.5px]">The sample name and details are placeholders. Using the design fills in yours.</p>
            {user?.id !== preview.authorId && <button type="button" className="text-3 mt-1 inline-flex min-h-11 items-center text-[12.5px] underline underline-offset-2 hover:text-[var(--text-1)]" onClick={() => setReporting(preview.id)}>Report this design</button>}
          </div>
        )}
      </Sheet>
      <ReportSheet open={!!reporting} onClose={() => setReporting(null)} kind="design" target={reporting ?? ""} what="this design" />
      <ConfirmSheet open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={remove} busy={using} title="Unpublish this design?" body="It will leave the gallery. Cards people already made from it are not affected." confirmLabel="Unpublish" />
    </div>
  );
}

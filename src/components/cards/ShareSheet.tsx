"use client";

import { useState, useSyncExternalStore } from "react";
import type { Card } from "@/lib/types";
import { api, errorMessage } from "@/lib/client/api";
import { isNativeApp, nativeShare } from "@/lib/client/native";
import { useToast } from "@/components/providers";
import { Field, Sheet, Spinner } from "@/components/ui";
import { IconCheck, IconCopy, IconDownload, IconShare } from "@/components/icons";

const subscribeNever = () => () => {};

export function ShareSheet({ card, open, onClose }: { card: Card; open: boolean; onClose: () => void }) {
  const toast = useToast();
  // Browser-only facts, read without an effect: the server snapshot keeps hydration stable.
  const origin = useSyncExternalStore(subscribeNever, () => window.location.origin, () => "");
  const canShare = useSyncExternalStore(subscribeNever, () => typeof navigator.share === "function" || isNativeApp(), () => false);
  const url = `${origin}/c/${card.slug}`;
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast("Link copied", "success");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast("Couldn't copy. Select the link and copy it manually.", "danger");
    }
  };
  const share = async () => {
    const data = { title: `${card.spec.content.name} — Pocket Card`, text: `Here's my card.`, url };
    // In the app this is the Android share sheet, whether or not the WebView has navigator.share.
    if (nativeShare(data)) return;
    try {
      await navigator.share(data);
    } catch {
      /* dismissed */
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Share Card">
      <div className="flex flex-col items-center">
        <div className="rounded-[22px] bg-[#f6f3ee] p-4 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={api.share.qrUrl(card.slug, "svg")} alt={`QR code linking to ${card.spec.content.name}'s card`} width={208} height={208} className="block size-[208px]" />
        </div>
        <p className="text-2 mt-3 text-center text-[13.5px]">Scan with any phone camera to open the card.</p>
      </div>
      <Field label="Card link" className="mt-5">
        <div className="flex gap-2">
          <input className="input min-w-0 flex-1" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
          <button type="button" className="btn btn-primary flex-none" onClick={copy}>{copied ? <IconCheck /> : <IconCopy />}{copied ? "Copied" : "Copy"}</button>
        </div>
      </Field>
      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {canShare && <button type="button" className="btn" onClick={share}><IconShare />Share…</button>}
        <a className="btn" href={api.share.qrUrl(card.slug, "png", 1024)} download={`${card.slug}-qr.png`}><IconDownload />QR as PNG</a>
        <a className="btn" href={api.share.qrUrl(card.slug, "svg")} download={`${card.slug}-qr.svg`}><IconDownload />QR as SVG</a>
      </div>
    </Sheet>
  );
}

const SUGGESTED_TAGS = ["minimal", "luxury", "tech", "creative", "classic", "bold", "dark", "light"];

export function PublishSheet({ card, open, onClose }: { card: Card; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(card.name);
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);

  const toggle = (t: string) => setTags((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : cur.length < 6 ? [...cur, t] : cur));
  const addCustom = () => {
    const t = custom.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "").slice(0, 24).replace(/-$/, "");
    if (t && !tags.includes(t)) toggle(t);
    setCustom("");
  };

  const publish = async () => {
    setBusy(true);
    try {
      await api.gallery.publish({ cardId: card.id, name: name.trim() || card.name, description: description.trim() || undefined, tags });
      toast("Published to the gallery", "success");
      onClose();
    } catch (e) {
      toast(errorMessage(e), "danger");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Publish to Gallery"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={publish} disabled={busy || !name.trim()}>{busy && <Spinner />}Publish Design</button>
        </>
      }
    >
      <p className="text-2 text-[14.5px] leading-relaxed">Others can use this design for their own card. Only the design is shared — your name and contact details are replaced with sample content.</p>
      <div className="mt-5 flex flex-col gap-4">
        <Field label="Design name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></Field>
        <Field label="Description (optional)"><textarea className="input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="Who is it for? What makes it distinctive?" /></Field>
        <div>
          <span className="field-label">Tags</span>
          <div className="flex flex-wrap gap-2">
            {[...new Set([...SUGGESTED_TAGS, ...tags])].map((t) => (
              <button key={t} type="button" className="chip" aria-pressed={tags.includes(t)} onClick={() => toggle(t)}>{t}</button>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <input className="input min-w-0 flex-1" placeholder="Add a tag" aria-label="Add a tag" value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} />
            <button type="button" className="btn flex-none" onClick={addCustom} disabled={!custom.trim()}>Add</button>
          </div>
        </div>
      </div>
    </Sheet>
  );
}

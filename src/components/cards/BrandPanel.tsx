"use client";

import { motion } from "motion/react";
import type { BrandProfile } from "@/lib/types";
import { Spinner, Switch } from "@/components/ui";
import { IconCheck } from "@/components/icons";

function Swatch({ color, label }: { color?: string; label: string }) {
  if (!color) return null;
  return (
    <li className="flex items-center gap-2.5">
      <span className="size-8 flex-none rounded-[10px] border border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]" style={{ background: color }} />
      <span className="min-w-0">
        <span className="text-3 block text-[11.5px] leading-tight">{label}</span>
        <span className="block font-mono text-[12px] uppercase leading-tight">{color}</span>
      </span>
    </li>
  );
}

const host = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** What the brand analyser found on the user's website. */
export function BrandPanel({
  brand,
  analyzing,
  error,
  useLogo,
  onUseLogo,
}: {
  brand: BrandProfile | null;
  analyzing: boolean;
  error: string | null;
  useLogo: boolean;
  onUseLogo: (v: boolean) => void;
}) {
  if (analyzing) {
    return (
      <div className="flex items-center gap-2.5 rounded-2xl border border-white/8 bg-white/[0.03] px-4 py-3.5 text-[14px]" role="status">
        <Spinner />
        <span className="text-2">Reading the website&rsquo;s logo, colours and fonts…</span>
      </div>
    );
  }
  if (error) {
    return (
      <p className="text-2 rounded-2xl border border-white/8 bg-white/[0.03] px-4 py-3.5 text-[13.5px] leading-relaxed" role="status">
        We couldn&rsquo;t read that website ({error}). We&rsquo;ll design from your description instead.
      </p>
    );
  }
  if (!brand) return null;

  const traits = [
    brand.scheme && (brand.scheme === "dark" ? "Dark look" : "Light look"),
    brand.corners && `${brand.corners[0].toUpperCase()}${brand.corners.slice(1)} corners`,
  ].filter(Boolean) as string[];

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 260, damping: 28 }}
      className="rounded-[20px] border border-white/10 bg-white/[0.035] p-4 sm:p-5"
      aria-label="Brand found on your website"
    >
      <div className="flex items-center gap-2 text-[13px] font-semibold">
        <span className="grid size-5 place-items-center rounded-full bg-champagne text-black"><IconCheck size={12} /></span>
        Brand found on {host(brand.website)}
      </div>

      <div className="mt-4 grid gap-5 sm:grid-cols-[auto_1fr]">
        <div className="flex flex-col items-start gap-2.5">
          <div
            className="grid h-20 w-36 place-items-center overflow-hidden rounded-2xl border border-white/10 p-3"
            style={{ background: brand.colors.background ?? (brand.scheme === "dark" ? "#0b0b0c" : "#ffffff") }}
          >
            {brand.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={brand.logoUrl} alt={`${brand.name ?? "Company"} logo`} className="max-h-full max-w-full object-contain" />
            ) : (
              <span className="text-[12px]" style={{ color: brand.colors.text ?? (brand.scheme === "dark" ? "#f4f4f5" : "#111111") }}>No logo found</span>
            )}
          </div>
          {brand.logoUrl && (
            <label className="flex items-center gap-2.5 text-[13px]">
              <Switch checked={useLogo} onChange={onUseLogo} label="Use this logo on my card" />
              <span>Use this logo</span>
            </label>
          )}
        </div>

        <div className="min-w-0">
          {brand.name && <p className="truncate text-[16px] font-semibold">{brand.name}</p>}
          <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4" aria-label="Brand colours">
            <Swatch color={brand.colors.primary} label="Brand" />
            <Swatch color={brand.colors.secondary} label="Secondary" />
            <Swatch color={brand.colors.background} label="Background" />
            <Swatch color={brand.colors.text} label="Text" />
          </ul>
          {(brand.fonts.heading || brand.fonts.body || traits.length > 0) && (
            <div className="mt-4 flex flex-wrap gap-2">
              {brand.fonts.heading && <span className="chip">Headings · {brand.fonts.heading}</span>}
              {brand.fonts.body && brand.fonts.body !== brand.fonts.heading && <span className="chip">Text · {brand.fonts.body}</span>}
              {traits.map((t) => (
                <span key={t} className="chip">{t}</span>
              ))}
            </div>
          )}
        </div>
      </div>
      <p className="text-3 mt-4 text-[12.5px] leading-relaxed">Your designs will start from these, so the card looks like it belongs to the same brand.</p>
    </motion.section>
  );
}

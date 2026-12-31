"use client";

import { useEffect, useState } from "react";
import { logoInk, type LogoInk } from "../logo-ink";

const SIZE = 160;
const known = new Map<string, Promise<LogoInk | null>>();

async function measure(url: string): Promise<LogoInk | null> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const k = SIZE / Math.max(img.naturalWidth, img.naturalHeight, 1);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round((img.naturalWidth || SIZE) * k));
  canvas.height = Math.max(1, Math.round((img.naturalHeight || SIZE) * k));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return logoInk(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
}

/** Colours of a logo; null until they are known, or when the picture cannot be read (another site's, or broken). */
export function useLogoInk(url: string | undefined): LogoInk | null {
  const [found, setFound] = useState<{ url: string; ink: LogoInk | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    let job = known.get(url);
    if (!job) {
      job = measure(url).catch((e) => { console.warn("Logo colours could not be read, it prints as it is:", e); return null; });
      known.set(url, job);
    }
    job.then((ink) => { if (live) setFound({ url, ink }); });
    return () => { live = false; };
  }, [url]);
  return found && found.url === url ? found.ink : null;
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { handOffCard } from "@/lib/client/card-handoff";
import { AnimatePresence, motion } from "motion/react";
import { FORMATS, type FormatId } from "@/lib/catalog";
import type { BrandProfile, BrandReading, GenerateRequest, GenerateResponse, Orientation } from "@/lib/types";
import { api, ApiError, errorMessage } from "@/lib/client/api";
import { extractDominantColors } from "@/lib/client/color";
import { backgroundRequest, type BackgroundChoice } from "@/lib/site-background";
import { useSession, useToast } from "@/components/providers";
import { Card3D, CardFit } from "@/components/card/Card3D";
import { BrandPanel } from "@/components/cards/BrandPanel";
import { Field, Segmented, Spinner, Switch } from "@/components/ui";
import { IconArrowRight, IconCheck, IconChevronLeft, IconClose, IconGem, IconImage, IconLock, IconSparkle, IconUpload, IconWand } from "@/components/icons";

const STEPS = ["Source", "Assets", "Preferences"] as const;

interface Upload { url: string; name: string }

function UploadTile({ label, hint, value, onChange, onFile, busy }: { label: string; hint: string; value: Upload | null; onChange: (v: Upload | null) => void; onFile: (f: File) => void; busy: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div>
      <span className="field-label">{label}</span>
      <div className="flex items-center gap-3 rounded-2xl border border-dashed border-white/15 bg-white/[0.025] p-3">
        <div className="grid size-16 flex-none place-items-center overflow-hidden rounded-xl border border-white/10 bg-white/5 text-[var(--text-3)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {value ? <img src={value.url} alt="" className="size-full object-contain" /> : busy ? <Spinner /> : <IconImage size={22} />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-medium">{value ? value.name : "No file chosen"}</p>
          <p className="text-3 mt-0.5 text-[12.5px] leading-snug">{hint}</p>
        </div>
        {value ? (
          <button type="button" className="btn btn-icon btn-sm flex-none !size-11" onClick={() => onChange(null)} aria-label={`Remove ${label.toLowerCase()}`}><IconClose size={16} /></button>
        ) : (
          <button type="button" className="btn btn-sm flex-none !min-h-11" onClick={() => input.current?.click()} disabled={busy}><IconUpload />Choose</button>
        )}
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" tabIndex={-1} aria-label={label} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
      </div>
    </div>
  );
}

export default function NewCardPage() {
  const router = useRouter();
  const toast = useToast();
  const { user } = useSession();
  const [step, setStep] = useState(0);

  // step 1
  const [website, setWebsite] = useState("");
  const [description, setDescription] = useState("");
  // brand analysis of the website
  const [brand, setBrand] = useState<BrandReading | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [brandError, setBrandError] = useState<string | null>(null);
  const [analyzedFor, setAnalyzedFor] = useState("");
  const [useSiteLogo, setUseSiteLogo] = useState(true);
  const [siteBackground, setSiteBackground] = useState<BackgroundChoice>("first");
  // step 2
  const [logo, setLogo] = useState<Upload | null>(null);
  const [reference, setReference] = useState<Upload | null>(null);
  const [assets, setAssets] = useState<Upload[]>([]);
  const [colors, setColors] = useState<string[]>([]);
  // Where the brand colours came from, so a new website can replace its own but never an upload's.
  const [colorsFrom, setColorsFrom] = useState<"site" | "upload" | null>(null);
  // Company name that was filled in from the analysed website (replaced when the website changes).
  const [autoCompany, setAutoCompany] = useState("");
  const [uploading, setUploading] = useState<string | null>(null);
  // null = untouched: show the signed-in user's name once the session has loaded.
  const [nameInput, setName] = useState<string | null>(null);
  const name = nameInput ?? user?.name ?? "";
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [emailInput, setEmail] = useState<string | null>(null);
  const email = emailInput ?? user?.email ?? "";
  const [phone, setPhone] = useState("");
  // step 3
  const [format, setFormat] = useState<FormatId | "auto">("auto");
  const [orientation, setOrientation] = useState<Orientation | "auto">("auto");
  const [motionPref, setMotionPref] = useState<"auto" | "animated" | "still">("auto");
  const [custom, setCustom] = useState(false);
  const [customPrompt, setCustomPrompt] = useState("");
  // results
  const [generating, setGenerating] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [result, setResult] = useState<GenerateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only the newest run may touch the results: an AI answer can arrive long after a restart.
  const run = useRef(0);
  // Starting again stops the older AI request, which would hold up the new one. Leaving the page does
  // not: the designs are there when the user comes back.
  const pending = useRef<AbortController | null>(null);
  const [saving, setSaving] = useState<number | null>(null);
  // Next keeps this page in memory after it is left: coming back must find the buttons working again.
  useEffect(() => () => setSaving(null), []);
  const assetInput = useRef<HTMLInputElement>(null);

  const upload = async (kind: string, file: File): Promise<Upload | null> => {
    setUploading(kind);
    try {
      const { url } = await api.uploads.create(file, kind === "logo" ? "logo" : "photo");
      return { url, name: file.name };
    } catch (e) {
      toast(errorMessage(e), "danger");
      return null;
    } finally {
      setUploading(null);
    }
  };

  const onLogo = async (file: File) => {
    const [up, cols] = await Promise.all([upload("logo", file), extractDominantColors(file, 4)]);
    if (up) {
      setLogo(up);
      if (!reference) {
        setColors(cols);
        setColorsFrom("upload");
      }
    }
  };
  const onReference = async (file: File) => {
    const [up, cols] = await Promise.all([upload("reference", file), extractDominantColors(file, 5)]);
    if (up) {
      setReference(up);
      setColors(cols);
      setColorsFrom("upload");
    }
  };
  const onAsset = async (file: File) => {
    const up = await upload("asset", file);
    if (up) setAssets((a) => [...a, up].slice(0, 4));
  };

  const SITE_LOGO_NAME = "Logo from your website";
  const applySiteLogo = (b: BrandProfile | null, on: boolean) => {
    if (!b?.logoUrl) return;
    if (on) setLogo((cur) => cur ?? { url: b.logoUrl!, name: SITE_LOGO_NAME });
    else setLogo((cur) => (cur?.url === b.logoUrl ? null : cur));
  };

  /** Read the website's logo, colours and fonts (cached server-side, so generating afterwards reuses it). */
  /** Drop everything that came from the previously analysed website (logo, colours, company). */
  const forgetSite = () => {
    applySiteLogo(brand, false);
    if (colorsFrom === "site") {
      setColors([]);
      setColorsFrom(null);
    }
    if (autoCompany && company.trim() === autoCompany) setCompany("");
    setAutoCompany("");
    setSiteBackground("first");
    setBrand(null);
    setBrandError(null);
  };

  const analyze = async () => {
    const site = website.trim();
    if (site === analyzedFor || analyzing) return;
    // Website changed (or was cleared): the old site's details must not leak into the new designs.
    if (analyzedFor) forgetSite();
    if (site.length < 4) {
      setAnalyzedFor("");
      return;
    }
    setAnalyzing(true);
    setBrandError(null);
    setAnalyzedFor(site);
    const companyNow = autoCompany && company.trim() === autoCompany ? "" : company.trim();
    try {
      const b = await api.brand(site);
      setBrand(b);
      if (b.name && !companyNow) {
        setCompany(b.name);
        setAutoCompany(b.name);
      }
      if (useSiteLogo) applySiteLogo(b, true);
      if (!reference && colorsFrom !== "upload" && b.colors.palette.length) {
        setColors(b.colors.palette.slice(0, 5));
        setColorsFrom("site");
      }
    } catch (e) {
      setBrand(null);
      setBrandError(errorMessage(e));
    } finally {
      setAnalyzing(false);
    }
  };

  const canContinue = step === 0 ? website.trim().length > 3 || description.trim().length > 8 : step === 1 ? name.trim().length > 0 : !custom || customPrompt.trim().length > 4;

  const fingerprint = (v: GenerateResponse["variants"][number]) => `${v.spec.layout}|${v.spec.background.effect}|${v.spec.typography}`;

  /** more=false starts fresh; more=true keeps the current designs and appends new, different ones. */
  const generate = async (more = false) => {
    const previous = more ? result : null;
    const id = ++run.current;
    const current = () => run.current === id;
    pending.current?.abort();
    const { signal } = (pending.current = new AbortController());
    setLoadingMore(more);
    if (!more) {
      setGenerating(true);
      setResult(null);
    }
    setError(null);
    setStep(3);
    const useCustom = custom && !!user?.premium;
    const { preferences: backgroundPreference, ...background } = backgroundRequest(siteBackground, !!brand?.look, brand?.sitePhotoUrl, reference?.url);
    const body: GenerateRequest = {
      mode: useCustom ? "custom" : "standard",
      website: website.trim() || undefined,
      description: description.trim() || undefined,
      content: { name: name.trim(), title: title.trim() || undefined, company: company.trim() || undefined, email: email.trim() || undefined, phone: phone.trim() || undefined, website: website.trim() || undefined, logoUrl: logo?.url },
      logoUrl: logo?.url,
      assetUrls: assets.length ? assets.map((a) => a.url) : undefined,
      referenceImageUrl: reference?.url,
      referenceColors: colors.length ? colors : undefined,
      preferences: {
        format: format === "auto" ? undefined : format,
        orientation: orientation === "auto" ? undefined : orientation,
        animated: motionPref === "auto" ? undefined : motionPref === "animated",
        ...backgroundPreference,
      },
      ...background,
      customPrompt: useCustom ? customPrompt.trim() : undefined,
      // Only let the server add the site's logo when the user hasn't turned it off or removed it.
      useSiteLogo: useSiteLogo && (!brand?.logoUrl || logo?.url === brand.logoUrl),
      variants: 3,
      seed: Math.floor(Math.random() * 2147483647),
      avoid: previous ? previous.variants.map(fingerprint).slice(-60) : undefined, // server caps the list at 60
    };
    // The model can take a minute or more. Show the built-in designs at once and let the AI ones
    // join them below, so nobody waits on an empty page (and nothing moves under the pointer).
    let instant: GenerateResponse | null = null;
    const quick = previous ? null : api.generate({ ...body, quick: true }, signal).then((r) => {
      instant = r;
      if (!current()) return;
      setResult(r);
      setGenerating(false);
      setLoadingMore(true);
    }).catch(() => {}); // the full request below reports what went wrong
    try {
      const next = await api.generate(body, signal);
      await quick;
      if (!current()) return;
      if (instant) {
        const base: GenerateResponse = instant;
        // Without an AI answer the server repeats the built-in designs: keep only its explanation.
        setResult(next.source === "llm" ? { ...next, variants: [...base.variants, ...next.variants] } : { ...base, warnings: next.warnings });
      } else if (previous) {
        const seen = new Set(previous.variants.map(fingerprint));
        const fresh = next.variants.filter((v) => !seen.has(fingerprint(v)));
        if (!fresh.length) toast("No new combinations left for these inputs. Try changing the description or preferences.");
        setResult({ ...next, variants: [...previous.variants, ...fresh] });
      } else {
        setResult(next);
      }
    } catch (e) {
      await quick;
      if (!current()) return;
      if (instant) {
        const base: GenerateResponse = instant;
        setResult({ ...base, warnings: ["The AI designs didn't arrive this time. Try More Variations, or start from one of these."] });
        return;
      }
      if (!previous) setResult(null);
      const msg = e instanceof ApiError && e.status === 403 ? "Custom designs need Premium. Turn it on in Settings, or switch off Custom Design." : errorMessage(e);
      if (previous) toast(msg, "danger");
      else setError(msg);
    } finally {
      if (current()) {
        setGenerating(false);
        setLoadingMore(false);
      }
    }
  };

  const pick = async (i: number) => {
    if (!result) return;
    const v = result.variants[i];
    setSaving(i);
    try {
      const card = await api.cards.create({ name: v.name, spec: v.spec });
      handOffCard(card);
      router.push(`/cards/${card.id}`);
    } catch (e) {
      toast(errorMessage(e), "danger");
      setSaving(null);
    }
  };

  // Load the editor's code while the user looks at the designs, so "Use This Design" opens it at once.
  const hasResult = !!result;
  useEffect(() => {
    if (hasResult) router.prefetch("/cards/preview");
  }, [hasResult, router]);

  return (
    <div className="mx-auto max-w-[1040px]">
      <Link href="/cards" className="text-2 mb-4 inline-flex min-h-11 items-center gap-1 text-[14px] hover:text-[var(--text-1)]"><IconChevronLeft size={16} />My Cards</Link>
      <h1 className="text-[30px] font-semibold leading-[1.08] sm:text-[38px]">{step < 3 ? "Create a card" : generating ? "Designing your card" : "Choose a direction"}</h1>

      {step < 3 && (
        <ol className="mt-5 flex items-center gap-2" aria-label="Progress">
          {STEPS.map((s, i) => (
            <li key={s} className="flex items-center gap-2" aria-current={i === step ? "step" : undefined}>
              <button type="button" disabled={i > step} onClick={() => setStep(i)} className={`flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full text-[13.5px] font-medium min-[420px]:pr-2 ${i === step ? "text-[var(--text-1)]" : "text-[var(--text-3)]"} ${i < step ? "cursor-pointer" : ""}`}>
                <span className="grid size-7 place-items-center rounded-full border text-[12px] font-semibold" style={i <= step ? { background: i < step ? "rgba(216,195,160,0.16)" : "var(--color-pearl)", color: i < step ? "var(--color-champagne)" : "#0b0b0d", borderColor: "transparent" } : { borderColor: "rgba(255,255,255,0.16)" }}>
                  {i < step ? <IconCheck size={14} /> : i + 1}
                </span>
                {/* narrow phones: only the current step is spelled out */}
                <span className={i === step ? "" : "max-[419px]:sr-only"}>{s}</span>
              </button>
              {i < STEPS.length - 1 && <span className="h-px w-5 flex-none bg-white/15 sm:w-10" aria-hidden />}
            </li>
          ))}
        </ol>
      )}

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22 }} className="mt-7">
          {step === 0 && (
            <section className="panel max-w-[680px] p-5 sm:p-7" aria-labelledby="s1">
              <h2 id="s1" className="text-[20px] font-semibold">Tell us about your business</h2>
              <p className="text-2 mt-1.5 text-[14.5px] leading-relaxed">Give a website, a description, or both. We read it to choose colours, type and tone.</p>
              <div className="mt-6 flex flex-col gap-5">
                <Field label="Website" hint="We read its logo, brand colours, fonts and background, and design to match.">
                  <div className="flex gap-2">
                    <input
                      className="input min-w-0 flex-1"
                      type="url"
                      inputMode="url"
                      placeholder="yourcompany.com"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                      onBlur={analyze}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          analyze();
                        }
                      }}
                      autoComplete="url"
                    />
                    <button type="button" className="btn flex-none" onClick={analyze} disabled={website.trim().length < 4 || analyzing || website.trim() === analyzedFor}>
                      {analyzing ? <Spinner /> : <IconSparkle />}Analyze
                    </button>
                  </div>
                </Field>
                {(analyzing || brand || brandError) && (
                  <BrandPanel
                    brand={brand}
                    analyzing={analyzing}
                    error={brandError}
                    useLogo={useSiteLogo}
                    onUseLogo={(v) => {
                      setUseSiteLogo(v);
                      applySiteLogo(brand, v);
                    }}
                    background={siteBackground}
                    onBackground={setSiteBackground}
                  />
                )}
                <Field label="Description" hint="What you do, who you serve, and the feeling the card should give.">
                  <textarea className="input" rows={4} maxLength={800} placeholder="Boutique architecture studio in Lisbon. Calm, precise, materials-led. Mostly residential clients." value={description} onChange={(e) => setDescription(e.target.value)} />
                </Field>
              </div>
            </section>
          )}

          {step === 1 && (
            <div className="grid gap-5 lg:grid-cols-2">
              <section className="panel p-5 sm:p-7" aria-labelledby="s2a">
                <h2 id="s2a" className="text-[20px] font-semibold">Your details</h2>
                <p className="text-2 mt-1.5 text-[14.5px]">These appear on every design. You can edit them later.</p>
                <div className="mt-6 grid gap-4 sm:grid-cols-2">
                  <Field label="Name" className="sm:col-span-2"><input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoComplete="name" required /></Field>
                  <Field label="Title"><input className="input" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} autoComplete="organization-title" placeholder="Principal Designer" /></Field>
                  <Field label="Company"><input className="input" value={company} maxLength={100} onChange={(e) => setCompany(e.target.value)} autoComplete="organization" /></Field>
                  <Field label="Email"><input className="input" type="email" inputMode="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></Field>
                  <Field label="Phone"><input className="input" type="tel" inputMode="tel" value={phone} maxLength={40} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" /></Field>
                </div>
              </section>
              <section className="panel p-5 sm:p-7" aria-labelledby="s2b">
                <h2 id="s2b" className="text-[20px] font-semibold">Brand assets</h2>
                <p className="text-2 mt-1.5 text-[14.5px]">All optional. PNG, JPG, WebP or SVG. Large photos are made smaller for you.</p>
                <div className="mt-6 flex flex-col gap-4">
                  <UploadTile label="Logo" hint="Transparent background works best." value={logo} onChange={setLogo} onFile={onLogo} busy={uploading === "logo"} />
                  <UploadTile label="Reference image" hint="A card, photo or moodboard you like. We pick up its colours." value={reference} onChange={(v) => { setReference(v); if (!v) { setColors([]); setColorsFrom(null); } }} onFile={onReference} busy={uploading === "reference"} />
                  {colors.length > 0 && (
                    <div>
                      <span className="field-label">Colours we found</span>
                      <ul className="flex flex-wrap gap-2" aria-label="Extracted colours">
                        {colors.map((c) => (
                          <li key={c} className="chip !pl-1.5"><span className="size-5 rounded-full border border-white/20" style={{ background: c }} /><span className="font-mono text-[11.5px] uppercase">{c}</span></li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div>
                    <span className="field-label">Other images</span>
                    <div className="flex flex-wrap gap-2.5">
                      {assets.map((a, i) => (
                        <div key={a.url} className="relative size-16 overflow-hidden rounded-xl border border-white/10 bg-white/5">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={a.url} alt={a.name} className="size-full object-cover" />
                          <button type="button" className="absolute inset-0 grid place-items-center bg-black/55 opacity-0 transition-opacity hover:opacity-100 focus-visible:opacity-100" onClick={() => setAssets((cur) => cur.filter((_, j) => j !== i))} aria-label={`Remove ${a.name}`}><IconClose size={18} /></button>
                        </div>
                      ))}
                      {assets.length < 4 && (
                        <button type="button" className="grid size-16 cursor-pointer place-items-center rounded-xl border border-dashed border-white/20 text-[var(--text-2)] hover:border-white/35 hover:text-[var(--text-1)]" onClick={() => assetInput.current?.click()} aria-label="Add an image" disabled={uploading === "asset"}>
                          {uploading === "asset" ? <Spinner /> : <IconUpload />}
                        </button>
                      )}
                      <input ref={assetInput} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" tabIndex={-1} aria-label="Other image" onChange={(e) => { const f = e.target.files?.[0]; if (f) onAsset(f); e.target.value = ""; }} />
                    </div>
                    <p className="field-hint">Photos or textures that could be used as a background.</p>
                  </div>
                </div>
              </section>
            </div>
          )}

          {step === 2 && (
            <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
              <section className="panel p-5 sm:p-7" aria-labelledby="s3a">
                <h2 id="s3a" className="text-[20px] font-semibold">Preferences</h2>
                <p className="text-2 mt-1.5 text-[14.5px]">Leave anything on Auto and we&rsquo;ll decide from your brand.</p>
                <div className="mt-6">
                  <span className="field-label">Format</span>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Format">
                    <button type="button" role="radio" aria-checked={format === "auto"} className="tile" onClick={() => setFormat("auto")}><span className="tile-title">Auto</span><span className="tile-desc">Best fit for your brand</span></button>
                    {FORMATS.filter((f) => f.id !== "custom").map((f) => (
                      <button key={f.id} type="button" role="radio" aria-checked={format === f.id} className="tile" onClick={() => setFormat(f.id)}>
                        <span className="tile-title">{f.label}</span>
                        <span className="tile-desc">{f.widthMm} × {f.heightMm} mm</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-6 grid gap-5 sm:grid-cols-2">
                  <div><span className="field-label">Orientation</span><Segmented label="Orientation" value={orientation} onChange={setOrientation} options={[{ value: "auto", label: "Auto" }, { value: "landscape", label: "Landscape" }, { value: "portrait", label: "Portrait" }]} /></div>
                  <div><span className="field-label">Motion</span><Segmented label="Motion" value={motionPref} onChange={setMotionPref} options={[{ value: "auto", label: "Auto" }, { value: "animated", label: "Animated" }, { value: "still", label: "Still" }]} /></div>
                </div>
              </section>

              <section className="panel relative h-fit overflow-hidden p-5 sm:p-7" aria-labelledby="s3b" style={{ background: "radial-gradient(90% 70% at 100% 0%, rgba(216,195,160,0.1), transparent 60%), linear-gradient(180deg, rgba(255,255,255,0.045), rgba(255,255,255,0.02))" }}>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <span className="chip chip-champagne mb-3"><IconGem size={13} />Premium</span>
                    <h2 id="s3b" className="text-[20px] font-semibold">Custom Design</h2>
                  </div>
                  <Switch checked={custom && !!user?.premium} onChange={setCustom} label="Custom design" disabled={!user?.premium} />
                </div>
                <p className="text-2 mt-2 text-[14.5px] leading-relaxed">Describe any silhouette and artwork, and the card is cut to it. A card shaped like a microchip, a guitar pick, a leaf.</p>
                {user?.premium ? (
                  <Field label="What should it look like?" className="mt-5">
                    <textarea className="input" rows={3} maxLength={300} disabled={!custom} placeholder="A card shaped like a microchip with gold pins" value={customPrompt} onChange={(e) => setCustomPrompt(e.target.value)} />
                  </Field>
                ) : (
                  <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-black/25 p-3.5">
                    <span className="grid size-10 flex-none place-items-center rounded-full bg-white/6 text-[var(--color-champagne)]"><IconLock size={18} /></span>
                    <p className="text-2 min-w-[9rem] flex-1 text-[13.5px] leading-snug">Custom shapes are part of Premium.</p>
                    <Link href="/settings" className="btn btn-sm flex-none !min-h-11">Open Settings</Link>
                  </div>
                )}
              </section>
            </div>
          )}

          {step === 3 && (
            <section aria-live="polite" aria-busy={generating}>
              {generating && (
                <>
                  <p className="text-2 -mt-3 mb-8 flex items-center gap-2.5 text-[15px]"><Spinner />Reading your brand and composing three directions…</p>
                  <div className="grid gap-6 md:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton rounded-[18px]" style={{ aspectRatio: "1.586", animationDelay: `${i * 0.15}s` }} />)}</div>
                </>
              )}
              {!generating && error && (
                <div className="panel max-w-[520px] p-7">
                  <h2 className="text-[19px] font-semibold">We couldn&rsquo;t generate designs</h2>
                  <p className="text-2 mt-2 text-[15px] leading-relaxed">{error}</p>
                  <div className="mt-5 flex gap-2.5"><button type="button" className="btn btn-primary" onClick={() => generate(false)}>Try Again</button><button type="button" className="btn" onClick={() => setStep(2)}>Back</button></div>
                </div>
              )}
              {!generating && result && (
                <>
                  <div className="-mt-3 mb-8 flex flex-wrap items-center gap-2.5">
                    <p className="text-2 text-[15px]">Pick one to start editing. Everything can be changed afterwards.</p>
                    <span className={`chip ${result.source === "llm" ? "chip-champagne" : ""}`}>{result.source === "llm" ? "Includes AI designs" : loadingMore ? "Instant designs" : "Offline generator"}</span>
                  </div>
                  {result.context?.title && <p className="text-3 -mt-5 mb-7 text-[13px]">Based on “{result.context.title}”{result.context.summary ? ` — ${result.context.summary.slice(0, 140)}` : ""}</p>}
                  <ul className="grid gap-x-6 gap-y-10 md:grid-cols-3">
                    {result.variants.map((v, i) => (
                      <motion.li key={i} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 240, damping: 26, delay: (i % 3) * 0.09 }} className="flex flex-col">
                        <CardFit spec={v.spec} aspect="16 / 11"><Card3D spec={v.spec} flipOnClick ambient={false} /></CardFit>
                        <h2 className="mt-6 text-[17px] font-semibold">{v.name}</h2>
                        <p className="text-2 mt-1.5 flex-1 text-[14px] leading-relaxed">{v.rationale}</p>
                        <button type="button" className="btn mt-4" onClick={() => pick(i)} disabled={saving !== null}>{saving === i ? <Spinner /> : <IconCheck />}Use This Design</button>
                      </motion.li>
                    ))}
                  </ul>
                  {loadingMore && (
                    <>
                    <p className="text-2 mt-12 flex items-center gap-2.5 text-[15px]"><Spinner />More designs are on the way. You can start with one of these now.</p>
                    <div className="mt-5 grid gap-6 md:grid-cols-3" aria-label="Generating more variations">{[0, 1, 2].map((i) => <div key={i} className="skeleton rounded-[18px]" style={{ aspectRatio: "1.586", animationDelay: `${i * 0.15}s` }} />)}</div>
                    </>
                  )}
                  {result.warnings && result.warnings.length > 0 && <p className="text-3 mt-8 text-[12.5px]">{result.warnings.join(" ")}</p>}
                  <div className="mt-10 flex flex-wrap gap-2.5">
                    <button type="button" className="btn" onClick={() => generate(true)} disabled={loadingMore}>{loadingMore ? <Spinner /> : <IconWand />}More Variations</button>
                    <button type="button" className="btn btn-ghost" onClick={() => generate(false)}>Start Over</button>
                    <button type="button" className="btn btn-ghost" onClick={() => setStep(2)}><IconChevronLeft />Change Inputs</button>
                  </div>
                </>
              )}
            </section>
          )}
        </motion.div>
      </AnimatePresence>

      {step < 3 && (
        <div className="mt-7 flex items-center justify-between gap-3">
          <button type="button" className="btn btn-ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}><IconChevronLeft />Back</button>
          {step < 2 ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (step === 0) analyze();
                setStep((s) => s + 1);
              }}
              disabled={!canContinue || uploading !== null}
            >
              Continue<IconArrowRight />
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-lg max-[400px]:!px-4" onClick={() => generate(false)} disabled={!canContinue}><IconSparkle />Generate Designs</button>
          )}
        </div>
      )}
    </div>
  );
}

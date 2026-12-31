import { readFile } from "node:fs/promises";
import { notFound } from "next/navigation";
import type { CardSpec } from "@/lib/types";
import { CardFit } from "@/components/card/Card3D";
import { CardRenderer } from "@/components/card/CardRenderer";

/**
 * Design lab (development only): renders generated variants from the JSON file written by
 * scripts/sample-designs.mjs, so generator changes can be judged side by side.
 * Open /dev/samples (set DEV_SAMPLES_FILE to read a different file).
 */
/** Reads a file on every visit, so it is never prerendered. */
export const instant = false;

interface Sample { brief: string; source: string; variants: Array<{ name: string; rationale?: string; spec: CardSpec }> }

export default async function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  const file = process.env.DEV_SAMPLES_FILE ?? "data/dev-samples.json";
  let samples: Sample[] = [];
  try {
    samples = JSON.parse(await readFile(file, "utf8"));
  } catch {
    return <main className="p-10">No samples yet. Run <code>node scripts/sample-designs.mjs</code>.</main>;
  }
  return (
    <main className="mx-auto max-w-[1500px] px-6 py-8">
      {samples.map((s, i) => (
        <section key={i} className="mb-10">
          <h2 className="mb-1 text-[15px] font-semibold">{i + 1}. {s.brief}</h2>
          <p className="text-3 mb-3 text-[12px]">source: {s.source}</p>
          <div className="grid grid-cols-3 gap-6">
            {s.variants.map((v, j) => (
              <figure key={j}>
                <CardFit spec={v.spec} aspect="16 / 11">
                  <CardRenderer spec={v.spec} still />
                </CardFit>
                <figcaption className="text-3 mt-2 text-[11px] leading-snug">
                  <b className="text-2">{v.name}</b> · {v.spec.layout} · {v.spec.typography} · {v.spec.background.effect} {v.spec.background.intensity.toFixed(2)} · {v.spec.finish} · {v.spec.format}
                  <br />
                  {Object.values(v.spec.palette).filter(Boolean).join(" ")}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}

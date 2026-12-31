import { readFile } from "node:fs/promises";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { CardSpec } from "@/lib/types";
import { CardFit } from "@/components/card/Card3D";
import { CardRenderer } from "@/components/card/CardRenderer";
import { PrintFace } from "@/components/print/PrintFace";

/**
 * Motion and print lab (development only). Shows the specs in DEV_MOTION_FILE, a JSON array of
 * { name, spec }. Query: ?only=name, ?view=print|still|live, ?cols=3, ?repeat=2, ?side=back
 */
type Query = Promise<Record<string, string | undefined>>;

export default function Page({ searchParams }: { searchParams: Query }) {
  if (process.env.NODE_ENV === "production") notFound();
  return <Suspense><Lab searchParams={searchParams} /></Suspense>;
}

async function Lab({ searchParams }: { searchParams: Query }) {
  const q = await searchParams;
  let list: Array<{ name: string; spec: CardSpec }> = [];
  try {
    list = JSON.parse(await readFile(process.env.DEV_MOTION_FILE ?? "data/dev-motion.json", "utf8"));
  } catch {
    return <main className="p-10">Set DEV_MOTION_FILE to a JSON array of name and spec.</main>;
  }
  if (q.only) list = list.filter((s) => q.only!.split(",").includes(s.name));
  const cards = Array.from({ length: Number(q.repeat) || 1 }, () => list).flat();
  const side = q.side === "back" ? "back" : "front";
  return (
    <main className="px-4 py-4">
      <div className="grid gap-5" style={{ gridTemplateColumns: `repeat(${Number(q.cols) || 3}, minmax(0, 1fr))` }}>
        {cards.map((s, i) => (
          <figure key={i} data-card={s.name}>
            <CardFit spec={s.spec} aspect="16 / 10.4">
              {q.view === "print" ? <PrintFace spec={s.spec} side={side} /> : <CardRenderer spec={s.spec} still={q.view === "still"} side={side} />}
            </CardFit>
            <figcaption className="text-3 mt-1 text-[11px]">{s.name}</figcaption>
          </figure>
        ))}
      </div>
    </main>
  );
}

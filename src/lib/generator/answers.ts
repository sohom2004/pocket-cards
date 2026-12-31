/**
 * Reading what a model wrote. An answer that parses but chooses nothing is refused like broken JSON:
 * otherwise the engine's own defaults would win the race as that model's design.
 */
import { isMotif, type Wish } from "./design";
import { extractJson } from "./llm";
import { readReading, readWishes } from "./prompt";
import type { Reading } from "./rules";
import { LlmVariantsSchema, type LlmVariants } from "./schema";

/** Art-director path: the wishes that name an idea, a look or a drawing we have. Null when there is none. */
export function readDirections(textOut: string): { wishes: Wish[]; reading: Reading } | null {
  try {
    const json = extractJson(textOut);
    const wishes = readWishes(json)?.filter((w) => w.idea || w.recipe || [w.graphic, ...(w.others ?? [])].some(isMotif));
    if (!wishes?.length) return null;
    // Ideas, drawings and words are the model's; type, colour, layout and format are the studio's.
    return { wishes: wishes.map(({ name, rationale, title, idea, graphic, others }): Wish => ({ name, rationale, title, idea, graphic, others })), reading: readReading(json) };
  } catch {
    return null;
  }
}

/** Whether a spec picks a layout, type or colours. With none of them the rest would be padded into a dull card; a built-in design is better. */
function choosesSomething(spec: Record<string, unknown>): boolean {
  const said = (v: unknown) => typeof v === "string" && !!v.trim();
  return ["layout", "typography", "palette"].some((k) => said(spec[k]) || (!!spec[k] && typeof spec[k] === "object" && Object.values(spec[k]).some(said)));
}

/** Free-form path: whole specs, or what is wrong with them for the repair round. */
export function readSpecs(textOut: string): { ok: true; data: LlmVariants } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = extractJson(textOut);
  } catch (e) {
    return { ok: false, error: `Invalid JSON: ${(e as Error).message}` };
  }
  // Accept a bare array or a single spec as well.
  if (Array.isArray(json)) json = { variants: json };
  else if (json && typeof json === "object" && !("variants" in json) && ("palette" in json || "layout" in json)) {
    json = { variants: [{ spec: json }] };
  }
  // Variants that put spec fields at top level instead of under "spec".
  if (json && typeof json === "object" && Array.isArray((json as { variants?: unknown }).variants)) {
    (json as { variants: unknown[] }).variants = (json as { variants: unknown[] }).variants.map((v) =>
      v && typeof v === "object" && !("spec" in v) ? { name: (v as { name?: unknown }).name, rationale: (v as { rationale?: unknown }).rationale, spec: v } : v,
    );
  }
  const res = LlmVariantsSchema.safeParse(json);
  if (res.success) {
    const variants = res.data.variants.filter((v) => choosesSomething(v.spec));
    return variants.length ? { ok: true, data: { variants } } : { ok: false, error: "variants: no spec has a layout, typography or palette; fill in layout, typography, palette and background" };
  }
  return { ok: false, error: res.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("\n") };
}

/**
 * Offline designer: the wizard's instant designs, the stand-in when no AI is configured, and the
 * filler when the AI fails. Every choice is made by the shared engine (design.ts); this file only
 * adds the built-in shapes for Premium's custom mode, where no model is there to draw one.
 */
import type { LayoutId } from "../catalog";
import { BUILTIN_SHAPES, buildBuiltinShape, matchBuiltinShapes } from "./custom";
import { designSet, hashString, type DesignContext, type DesignedVariant } from "./design";

/** Layouts that keep clear of an unusual outline: text in the middle, nothing hugging the edge. */
const SHAPE_LAYOUTS: Record<"landscape" | "portrait", LayoutId[]> = {
  landscape: ["centered", "classic", "stacked"],
  portrait: ["centered", "badge", "stacked"],
};

/**
 * On one background for all cards only the arrangement tells custom shapes apart. Gives the layout for
 * each card in turn: its own, or the first free one that keeps clear of the outline.
 */
export function distinctLayouts(cards: Array<{ layout: LayoutId; orientation: "landscape" | "portrait" }>): LayoutId[] {
  const taken = new Set<LayoutId>();
  return cards.map(({ layout, orientation }) => {
    const free = [layout, ...SHAPE_LAYOUTS[orientation], orientation === "portrait" ? "classic" as const : "badge" as const].find((l) => !taken.has(l)) ?? layout;
    taken.add(free);
    return free;
  });
}

export function fallbackVariants(ctx: DesignContext, n: number, custom: boolean): DesignedVariant[] {
  const designs = designSet(ctx, n);
  if (!custom) return designs;
  const { req } = ctx;
  const matched = matchBuiltinShapes(`${req.customPrompt ?? ""} ${req.description ?? ""}`);
  const shapes = matched.length ? [matched[0]] : rotate(BUILTIN_SHAPES, hashString(`${req.seed ?? ""}|${req.customPrompt ?? ""}`) % BUILTIN_SHAPES.length);
  return designs.map((d, i) => {
    const shape = shapes[i % shapes.length];
    const orientation = req.preferences?.orientation ?? shape.orientation;
    const customShape = buildBuiltinShape(shape, d.basePalette, orientation);
    return {
      ...d,
      rationale: `${customShape.description ?? "Custom shape"}. ${d.rationale}`,
      spec: { ...d.spec, format: "custom", orientation, layout: SHAPE_LAYOUTS[orientation][i % 3], cornerRadiusMm: undefined, customShape },
    };
  });
}

function rotate<T>(arr: readonly T[], by: number): T[] {
  return [...arr.slice(by), ...arr.slice(0, by)];
}

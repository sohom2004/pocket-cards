// Words on a custom shape stay inside its outline, whatever the outline, the layout or the name.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

const { planFront } = await import("@/components/card/fit");
const { placeFront } = await import("@/components/card/place");
const { LAYOUTS, TYPOGRAPHY } = await import("@/lib/catalog");
const { DEFAULT_SPEC } = await import("@/lib/defaults");
const { flatten } = await import("@/lib/print-shape");
const { BUILTIN_SHAPES, buildBuiltinShape } = await import("@/lib/generator/custom");
const { enforceDesignRules } = await import("@/lib/generator/design");

/** Clear space between a word and the outline, in mm. */
const MARGIN = 0.8;
/** Outlines that models drew for "a guitar pick". The first runs out of its box at the bottom, where the card ends. */
const DRAWN = [
  "M444,16 C590,16 700,80 770,180 C840,280 840,428 770,528 C700,628 590,692 444,692 C298,692 188,628 118,528 C48,428 48,280 118,180 C188,80 298,16 444,16 Z",
  "M 444.5 40 C 610 40 849 200 849 345 C 849 490 610 468 444.5 468 C 279 468 40 490 40 345 C 40 200 279 40 444.5 40 Z",
  "M 444.5 58 C 610 58 849 218 849 352 C 849 486 610 450 444.5 450 C 279 450 40 486 40 352 C 40 218 279 58 444.5 58 Z",
  "M 444.5 50 C 610 50 849 210 849 350 C 849 490 610 458 444.5 458 C 279 458 40 490 40 350 C 40 210 279 50 444.5 50 Z",
];
const PEOPLE = [
  { name: "Tomas Lind", title: "Guitar Teacher", email: "tomas@lateguitar.example", socials: [] },
  { name: "Bo", socials: [] },
  { name: "Dr. Alexandra Papadopoulou-Constantinescu", title: "Head of International Partnerships", company: "Northern Lights Hospitality", tagline: "Quiet rooms by the sea", email: "alexandra.papadopoulou@northernlights.example", phone: "+46 70 123 45 67", website: "northernlights.example", address: "12 Harbour Street, 411 04 Gothenburg", socials: [] },
];

const shapes = ["landscape", "portrait"].flatMap((orientation) => [
  ...BUILTIN_SHAPES.map((b) => ({ id: b.id, orientation, customShape: buildBuiltinShape(b, DEFAULT_SPEC.palette, orientation) })),
  ...DRAWN.map((path, i) => ({ id: `drawn ${i + 1}`, orientation, customShape: { path, viewBox: { w: 889, h: 508 } } })),
]);

/** Inside the way a browser cuts the card: by how often the outline's closed pieces go round the point. */
function insideOf({ path, wMm, hMm }) {
  const pieces = path.split(/(?=M)/).map((d) => flatten(d).map(([x, y]) => [x / 10, y / 10]));
  return (x, y) => {
    let turns = 0;
    for (const p of pieces) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [ax, ay] = p[i], [bx, by] = p[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) turns += ay > by ? 1 : -1;
    }
    return turns !== 0 && x >= 0 && y >= 0 && x <= wMm && y <= hMm;
  };
}

/** Every line of text as a box. A large initial's line is taller than its letters, so only those count. */
const linesOf = ({ kind, box, lines, align }) => lines.map((text, i) => {
  const h = box.h / lines.length, letters = kind === "initials" ? 0.6 : 1;
  return { kind, text, align, x: box.x, w: box.w, y: box.y + h * (i + (1 - letters) / 2), h: h * letters };
});

function outside(spec) {
  const { parts, geo } = placeFront(spec), inside = insideOf(geo), out = [];
  for (const l of parts.flatMap(linesOf)) {
    const [x0, x1] = [l.x - MARGIN, l.x + l.w + MARGIN];
    const edge = Array.from({ length: 13 }, (_, i) => x0 + ((x1 - x0) * i) / 12).flatMap((x) => [l.y - MARGIN, l.y + l.h / 2, l.y + l.h + MARGIN].map((y) => [x, y]));
    if (!edge.every(([x, y]) => inside(x, y))) out.push(`${l.kind} "${l.text}"`);
  }
  return out;
}

const card = (shape, content, layout, typography = "swiss") => ({ ...DEFAULT_SPEC, format: "custom", orientation: shape.orientation, customShape: shape.customShape, layout, typography, content, background: { effect: "solid", intensity: 0.3, colors: [] } });

describe("custom shapes", () => {
  for (const shape of shapes) test(`${shape.id}, ${shape.orientation}: every line of every layout and typeface stands inside`, () => {
    const cut = [];
    for (const { id: layout } of LAYOUTS) for (const { id: type } of TYPOGRAPHY) for (const content of PEOPLE) {
      const spec = card(shape, content, layout, type), { parts } = placeFront(spec);
      assert.equal(parts.filter((p) => p.kind === "name").length, 1, `${layout}: no name`);
      for (const what of outside(spec)) cut.push(`${layout} ${type}: ${what}`);
    }
    assert.deepEqual(cut, []);
  });

  test("a generated card shows an ordinary person's details in full", () => {
    for (const shape of shapes) for (const { id: layout } of LAYOUTS) {
      const spec = enforceDesignRules(card(shape, PEOPLE[0], layout), {}), plan = planFront(spec);
      assert.ok(plan.fits, `${shape.id} ${shape.orientation} ${layout} → ${spec.layout}`);
      // Some upright shapes are narrower than the address is long.
      if (shape.orientation === "landscape") assert.ok(!plan.broken, `${shape.id} ${layout} → ${spec.layout}: address on two lines`);
      assert.deepEqual([spec.format, spec.orientation, spec.customShape], ["custom", shape.orientation, shape.customShape]);
      assert.deepEqual(outside(spec), []);
    }
  });
});

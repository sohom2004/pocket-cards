// A palette or effect the person picks is always visible, and the card keeps its arrangement.
// Run: node --import ./tests/ts-loader.mjs --test tests/restyle.test.mjs
import { test, describe } from "node:test";
import assert from "node:assert/strict";

const { hiddenByMotion, layoutsFor, withEffect, withPalette, withPicture } = await import("@/lib/restyle");
const { contrast } = await import("@/lib/client/color");
const { isMeasured } = await import("@/components/card/fit");
const { motionColors } = await import("@/lib/motion");
const { EFFECTS, PALETTES } = await import("@/lib/catalog");
const { DEFAULT_SPEC } = await import("@/lib/defaults");

const motion = { family: "strokes", speed: 1, density: 0.5, scale: 1, direction: 90, seed: 4, colors: ["#111a2e", "#f1e3b2"] };
const fresh = { ...DEFAULT_SPEC, layout: "classic", palette: { background: "#ffffff", surface: "#eeeeee", ink: "#111111", muted: "#555555", accent: "#aa2200" }, background: { effect: "mesh", intensity: 0.6, colors: ["#ffcb8a", "#fec3f2"], angle: 128, motion } };
const older = { ...fresh, background: { effect: "mesh", intensity: 0.6 } };
const colours = ({ background, surface, ink, muted, accent, accent2 }) => ({ background, surface, ink, muted, accent, accent2 });

describe("another palette", () => {
  test("replaces the background's own colours and those of its movement", () => {
    for (const p of PALETTES) {
      const s = withPalette(fresh, colours(p));
      assert.deepEqual(s.background.colors, []);
      assert.equal(s.background.angle, undefined);
      assert.ok(motionColors(s.background, s.palette).every((c) => Object.values(s.palette).includes(c)), p.id);
      assert.equal(s.background.motion.seed, motion.seed);
      assert.ok(isMeasured(s));
    }
  });
  test("a card saved before backgrounds had colours keeps its arrangement", () => {
    const s = withPalette(older, colours(PALETTES[0]));
    assert.deepEqual(s.background, older.background);
    assert.equal(isMeasured(s), false);
  });
  test("another text colour leaves the background alone, another accent does not", () => {
    assert.deepEqual(withPalette(fresh, { ink: "#222222" }).background, fresh.background);
    assert.deepEqual(withPalette(fresh, { accent: "#0044ff" }).background.colors, []);
  });
  test("the card passed in is never changed", () => {
    const before = structuredClone(fresh);
    withPalette(fresh, colours(PALETTES[1]));
    withEffect(fresh, "solid");
    assert.deepEqual(fresh, before);
  });
});

describe("another effect", () => {
  test("stops the website's movement, which would cover it, and can be undone", () => {
    for (const { id } of EFFECTS) {
      const s = withEffect(fresh, id);
      assert.equal(s.background.effect, id);
      assert.deepEqual(s.background.motion, { ...motion, off: true });
      assert.ok(isMeasured(s));
      assert.equal(isMeasured(withEffect(older, id)), false);
    }
  });
  test("drops background colours the text cannot be read on", () => {
    const s = { ...fresh, background: { effect: "soft-gradient", intensity: 0.5, colors: ["#ffffff", "#333333"] } };
    assert.deepEqual(withEffect(s, "paper").background.colors, []);
    assert.deepEqual(withEffect(fresh, "paper").background.colors, fresh.background.colors);
  });
});

describe("editing without changing", () => {
  test("a colour that is already shown changes nothing, however it is written", () => {
    assert.equal(withPalette(fresh, { accent: "#AA2200" }), fresh);
    assert.equal(withPalette(fresh, { background: "#fff" }), fresh);
    // Without a second accent its field shows the first one.
    assert.equal(withPalette(fresh, { accent2: "#aa2200" }), fresh);
    assert.notEqual(withPalette(fresh, { accent2: "#0044ff" }), fresh);
  });
});

describe("a background picture", () => {
  test("is not hidden under a moving background, and keeps its opacity", () => {
    const s = withPicture(fresh, "/api/files/abcdef");
    assert.equal(s.background.imageUrl, "/api/files/abcdef");
    assert.equal(s.background.motion.off, true);
    assert.equal(hiddenByMotion(s.background).picture, false);
    assert.equal(withPicture({ ...fresh, background: { ...fresh.background, imageOpacity: 0.8 } }, "/x").background.imageOpacity, 0.8);
    assert.equal("motion" in withPicture(older, "/x").background, false);
  });
  test("brings light or dark colours to go with it, once its brightness is known", () => {
    const light = { background: "#ffffff", surface: "#eeeeee", ink: "#111111", muted: "#555555", accent: "#aa2200" }, dark = { ...light, background: "#101820", surface: "#182430", ink: "#ffffff", muted: "#aabbcc" };
    const isLight = ({ palette: p }) => contrast(p.ink, "#000000") < contrast(p.background, "#000000");
    for (const palette of [light, dark]) for (const tone of ["light", "dark"]) {
      const card = { ...fresh, palette }, s = withPicture(card, "/x", tone);
      assert.equal(isLight(s), tone === "light");
      assert.ok(contrast(s.palette.ink, s.palette.background) >= 7 && contrast(s.palette.muted, s.palette.background) >= 4.5);
      assert.equal(s.palette === palette, isLight(card) === (tone === "light"), "colours that fit already stay");
      assert.equal(s.palette.accent, palette.accent);
      assert.equal(withPicture(s, "/y").background.imageTone, undefined, "the tone belongs to one picture");
    }
  });
  test("does not stop movement that shows it", () => {
    for (const family of ["zoom", "waves"]) assert.equal(withPicture({ ...fresh, background: { ...fresh.background, motion: { ...motion, family } } }, "/x").background.motion.off, undefined, family);
  });
  test("settings are hidden exactly where the movement covers their part", () => {
    const hidden = (family, effect = "mesh") => Object.values(hiddenByMotion({ ...fresh.background, effect, motion: { ...motion, family } })).map(Number).join("");
    assert.deepEqual(["strokes", "blend", "pan", "waves", "streams", "zoom"].map((f) => hidden(f)), ["111", "111", "111", "000", "000", "001"]);
    assert.equal(hidden("pan", "grid"), "011");
    assert.equal(hiddenByMotion(older.background).effect, false);
  });
});

describe("the figure layout", () => {
  const offered = (s) => layoutsFor(s).some((l) => l.id === "figure");
  const plain = { ...fresh, background: { effect: "solid", intensity: 0.5, colors: [] } };
  test("is offered only with something to fill its half", () => {
    assert.equal(offered(plain), false);
    assert.equal(offered({ ...plain, motif: "logo" }), false);
    assert.equal(offered({ ...plain, motif: "leaf" }), true);
    assert.equal(offered(fresh), true);
    assert.equal(offered({ ...plain, layout: "figure" }), true, "the card's own layout stays in the list");
  });
});

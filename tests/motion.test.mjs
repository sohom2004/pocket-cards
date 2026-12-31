// Moving backgrounds: validation, wiring helper, reading movement from a page's code. Run: node --import ./tests/ts-loader.mjs --test tests/motion.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";

const load = (m) => import(`@/${m}`);
let motion, read, css, dom, schema, paint, color;
before(async () => {
  [motion, read, css, dom, schema, paint, color] = await Promise.all(["lib/motion", "lib/generator/motion", "lib/generator/css", "lib/generator/dom", "lib/generator/schema", "components/card/motion/paint", "lib/client/color"].map(load));
});

describe("validation", () => {
  test("rejects anything that names no known family", () => {
    for (const v of [null, undefined, 1, "blend", [], {}, { family: "video" }, { family: "constructor" }, { family: "__proto__" }]) assert.equal(motion.cleanMotion(v), undefined);
  });
  test("clamps numbers, drops bad colours and unknown keys, stays JSON-safe", () => {
    const m = motion.cleanMotion({ family: "blend", speed: 99, density: -3, scale: NaN, direction: -90, seed: 1.7, colors: ["#FFAA00", "red", "url(x)", 5], script: "x" });
    assert.deepEqual(m, { family: "blend", speed: 2, density: 0, scale: 1, direction: 270, seed: 1, colors: ["#ffaa00"] });
    assert.deepEqual(motion.cleanMotion(JSON.parse(JSON.stringify(m))), m);
  });
  test("a saved card keeps its movement, and a card without any gains no key", () => {
    const base = { version: 1, format: "credit", orientation: "landscape", layout: "classic", typography: "swiss", palette: { background: "#ffffff", surface: "#eeeeee", ink: "#111111", muted: "#555555", accent: "#3355ff" }, animation: "none", finish: "matte", content: { name: "A", socials: [] }, back: { enabled: false, style: "qr" } };
    const parse = (background) => schema.CardSpecSchema.parse({ ...base, background }).background;
    assert.equal(parse({ effect: "solid", intensity: 0.5, motion: { family: "waves", seed: 3 } }).motion.family, "waves");
    assert.equal(parse({ effect: "solid", intensity: 0.5, motion: { family: "nope" } }).motion, undefined);
    assert.ok(!("motion" in JSON.parse(JSON.stringify(parse({ effect: "solid", intensity: 0.5 })))));
  });
});

describe("switched off", () => {
  test("the movement stays in the saved card, whole, and can be switched back on", () => {
    const m = motion.cleanMotion({ family: "strokes", seed: 7, colors: ["#112233"], off: true });
    assert.equal(m.off, true);
    assert.deepEqual(motion.cleanMotion({ ...m, off: undefined }), motion.cleanMotion({ family: "strokes", seed: 7, colors: ["#112233"] }));
    assert.ok(!("off" in motion.cleanMotion({ family: "strokes", off: "yes" })));
  });
});

describe("backdrop to card background", () => {
  const text = { ink: "#111111", muted: "#444444" };
  test("uncertain backdrops give nothing", () => {
    assert.equal(motion.backdropToBackground(undefined, text), null);
    assert.equal(motion.backdropToBackground({ kind: "mesh", base: "#ffffff", colors: ["#ff0000"], confidence: 0.4 }, text), null);
  });
  test("keeps the movement, with a composition that is the same for the same site", () => {
    const b = { kind: "solid", base: "#ffffff", colors: [], confidence: 0.9, motion: { family: "streams", speed: 1, density: 0.5, scale: 1, direction: 90, seed: 1, colors: ["#6755e6"] } };
    const one = motion.backdropToBackground(b, text, "a.example"), two = motion.backdropToBackground(b, text, "a.example"), other = motion.backdropToBackground(b, text, "b.example");
    assert.deepEqual(one, two);
    assert.notEqual(one.motion.seed, other.motion.seed);
  });
  test("a zoom without a picture is dropped", () => {
    const b = { kind: "solid", base: "#ffffff", colors: [], confidence: 0.9, motion: { family: "zoom", speed: 1, density: 0.5, scale: 1, direction: 90, seed: 1 } };
    assert.equal(motion.backdropToBackground(b, text).motion, undefined);
  });
  test("the calm area makes text readable on every colour of the scene", () => {
    for (const [ink, ground, colors] of [["#444444", "#ffffff", ["#ff0000", "#1122aa", "#000000"]], ["#dddddd", "#0b0c11", ["#ffffff", "#f1e3b2"]]]) {
      const k = motion.quietStrength([ink], ground, colors);
      for (const c of colors) assert.ok(color.contrast(ink, color.mix(c, ground, k)) >= 4.5, `${ink} over ${c} at ${k}`);
    }
  });
});

describe("drawing", () => {
  /** Records every call, so two frames can be compared without a canvas. */
  const recorder = (log = []) => {
    const ctx = new Proxy({}, {
      get: (t, k) => (k in t ? t[k] : (...a) => {
        log.push([k, ...a.map((x) => (typeof x === "number" ? Math.round(x * 100) / 100 : x?.data ? [0, 1, 2, 3].map((q) => Math.round(x.data.slice((q * x.data.length) / 4, ((q + 1) * x.data.length) / 4).filter((_, i) => i % 4 === 0).reduce((n, v) => n + v, 0) / 200)).join() : typeof x))]);
        if (/Gradient/.test(k)) return { addColorStop: (at, c) => log.push(["stop", at, c]) };
        if (k === "createImageData") return { data: new Uint8ClampedArray(a[0] * a[1] * 4), width: a[0], height: a[1] };
        return undefined;
      }),
      set: (t, k, v) => { t[k] = v; if (typeof v !== "object") log.push([k, typeof v === "number" ? Math.round(v * 1000) / 1000 : v]); return true; },
    });
    return { ctx, log };
  };
  test("every canvas family repeats without a seam and draws the same still frame each time", () => {
    let shared = [];
    globalThis.document = { createElement: () => { const c = { width: 0, height: 0 }; const { ctx } = recorder(shared); c.getContext = () => { Object.defineProperty(ctx, "canvas", { value: c, configurable: true }); return ctx; }; return c; } };
    globalThis.Path2D = class { moveTo() {} lineTo() {} arc() {} addPath() {} closePath() {} bezierCurveTo() {} quadraticCurveTo() {} };
    try {
      for (const f of Object.values(motion.MOTION_FAMILIES).filter((x) => x.canvas)) {
        const scene = { motion: motion.cleanMotion({ family: f.id, seed: 42 }), colors: ["#112244", "#4477cc", "#ffcc88"], ground: "#0b0c11", inks: ["#ffffff"], quiet: [[0, 0, 40, 100]] };
        // Numbers are rounded and sorted: an arc is compared by direction, and a ring turned on by one dash is the same picture drawn in another order.
        const picture = (json) => JSON.parse(json).map((c) => (c[0] === "arc" ? [...c.slice(0, 4), Math.cos(c[4]), Math.sin(c[4]), c[5] - c[4]] : c)).map((c) => JSON.stringify(c.map((x) => (typeof x === "number" ? Math.round(x * 10) / 10 + 0 : x)))).sort();
        const same = (a, b) => { const x = picture(a), y = picture(b), off = x.filter((v, i) => v !== y[i]).length; return x.length === y.length && off <= x.length * 0.02; };
        const frame = (phase) => { shared = []; const { ctx, log } = recorder(shared); paint.preparePainter(320, 200, scene)(ctx, phase); return JSON.stringify(log); };
        assert.equal(frame(0), frame(0), `${f.id}: still frame is repeatable`);
        assert.ok(same(frame(0), frame(1)), `${f.id}: end of the loop meets the start`);
        assert.notEqual(frame(0), frame(0.13), `${f.id}: moves`);
      }
    } finally { delete globalThis.document; delete globalThis.Path2D; }
  });
});

describe("reading movement from CSS", () => {
  const moving = (style, html = `<div class="hero-bg"></div>`) => {
    const sheets = [{ css: `.hero-bg{position:absolute;inset:0;${style}}` }];
    if (style.includes("@@")) { const [a, b] = style.split("@@"); sheets[0].css = `.hero-bg{position:absolute;inset:0;${a}} ${b}`; }
    const root = dom.parseHtml(`<html><body><section>${html}<h1>Hello there</h1></section></body></html>`);
    const els = []; dom.walk(root, (e) => { if (/hero-bg/.test(e.attrs.class ?? "")) els.push(e); });
    return read.cssMotion(els, new css.Styles(sheets), read.readKeyframes(sheets));
  };
  test("a sliding gradient, with its pace and direction", () => {
    const m = moving("background:linear-gradient(90deg,#f00,#00f,#f00);background-size:400% 400%;animation:slide 24s ease infinite@@@keyframes slide{0%{background-position:0% 50%}100%{background-position:100% 50%}}");
    assert.equal(m.family, "pan"); assert.equal(m.speed, 1); assert.equal(m.direction, 90);
  });
  test("a slow picture zoom, blurred glows and grain", () => {
    assert.equal(moving("background-image:url(/hero.jpg);animation:kb 20s infinite alternate@@@keyframes kb{to{transform:scale(1.2)}}").family, "zoom");
    assert.equal(moving("background:#f0f;filter:blur(80px);animation:drift 12s infinite@@@keyframes drift{50%{transform:translate(30px,40px) scale(1.1)}}").family, "blobs");
    assert.equal(moving("background-image:url(/noise.png);animation:n 1s steps(4) infinite@@@keyframes n{50%{transform:translate(-5%,5%)}}").family, "grain");
  });
  test("entrances and unknown names are not movement", () => {
    assert.equal(moving("background:linear-gradient(#f00,#00f);animation:in 1s forwards@@@keyframes in{from{background-position:0 0}to{background-position:9px 0}}"), null);
    assert.equal(moving("background:linear-gradient(#f00,#00f);animation:missing 9s infinite"), null);
  });
});

describe("reading movement from scripts, as text", () => {
  const raf = "requestAnimationFrame(t);var c=e.getContext('2d');";
  test("recognises the families it can draw", () => {
    assert.equal(read.familyOf(`${raf}c.lineCap="round";var r=(t*s+o)%1;c.moveTo(1,2);c.lineTo(3,4)`).family, "streams");
    assert.equal(read.familyOf(`${raf}c.lineCap="round";swirl(x,y);c.lineTo(3,4)`).family, "strokes");
    assert.equal(read.familyOf(`${raf}Math.random();Math.random();Math.random();p.x+=p.vx;c.arc(1,2,3,0,7)`).family, "particles");
    assert.equal(read.familyOf("requestAnimationFrame;gl_FragColor=vec4(mix(a,b,snoise(p)),1.)").family, "blend");
    assert.equal(read.familyOf("requestAnimationFrame;gl_FragColor=x;uniform float twist;displace(p)").family, "ribbons");
  });
  test("ordinary code draws nothing", () => {
    assert.equal(read.familyOf("requestAnimationFrame(()=>el.focus())"), null);
    assert.equal(read.familyOf("console.log('wave')"), null);
  });
  test("long input is read in time that grows with its length", () => {
    const t = process.cpuUsage();
    assert.deepEqual(read.colorsIn(`[${`"#fff"${" ".repeat(400)}`.repeat(12)}x`), []);
    assert.deepEqual(read.colorsIn(`["#111111"  "#222222" ,\n"#333333"]`), ["#111111", "#222222", "#333333"]);
    read.readKeyframes([{ css: "@keyframes a{".repeat(200_000) }]);
    const used = process.cpuUsage(t);
    assert.ok((used.user + used.system) / 1000 < 2000);
  });
  test("finds the largest colour list", () => assert.deepEqual(read.colorsIn(`a=["#fff","#000"];b=["#112233","#445566","#778899"]`), ["#112233", "#445566", "#778899"]));
  test("movement without the colours it needs is not used", () => {
    const found = { family: "ribbons", confidence: 0.7, speed: 1, direction: 90, colors: [] };
    const back = { kind: "solid", base: "#ffffff", colors: [], confidence: 0.9 };
    assert.equal(read.settleMotion(found, back, "#ff0000", "x.example"), undefined);
    assert.equal(read.settleMotion(null, back, "#ff0000", "x.example"), undefined);
    const ok = read.settleMotion(found, { ...back, colors: ["#ff9615", "#fd86e5", "#c7c8fb"] }, undefined, "x.example");
    assert.deepEqual(motion.cleanMotion(ok), ok);
  });
});

describe("the drawing loop", () => {
  let now = 0;
  /** A browser with frames and visibility under our control. */
  const stage = async () => {
    const frames = new Map(), listeners = new Set();
    let id = 0, seen;
    globalThis.document = { hidden: false, documentElement: { hasAttribute: () => false, getAttribute: () => null, dataset: {} }, addEventListener: (_, f) => listeners.add(f), removeEventListener: (_, f) => listeners.delete(f) };
    globalThis.requestAnimationFrame = (f) => { frames.set(++id, f); return id; };
    globalThis.cancelAnimationFrame = (n) => frames.delete(n);
    globalThis.IntersectionObserver = class { constructor(cb) { seen = cb; } observe() {} unobserve() {} disconnect() {} };
    const { addRunner } = await load("components/card/motion/loop");
    const run = (n) => { for (let i = 0; i < n; i++) { now += 34; const due = [...frames.values()]; frames.clear(); due.forEach((f) => f(now)); } };
    return { addRunner, run, frames, listeners, hide: (v) => { document.hidden = v; listeners.forEach((f) => f()); }, show: (el) => seen([{ target: el, isIntersecting: true, intersectionRect: { width: 300, height: 200 } }]) };
  };
  const card = () => { const el = { closest: () => null, dataset: {} }; const c = { el, steps: 0, step() { c.steps++; }, rest() {} }; return c; };
  after(() => { for (const k of ["document", "requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver"]) delete globalThis[k]; });

  test("a hidden tab asks for no frames, and coming back carries on", async () => {
    const s = await stage(), a = card(), stop = s.addRunner(a);
    s.show(a.el); s.run(10);
    assert.ok(a.steps >= 9);
    const before = a.steps;
    s.hide(true); s.run(10);
    assert.equal(a.steps, before); assert.equal(s.frames.size, 0);
    s.hide(false); s.run(5);
    assert.ok(a.steps > before);
    stop();
  });
  test("a removed card is never drawn again, and the last one takes everything with it", async () => {
    const s = await stage(), a = card(), b = card(), stopA = s.addRunner(a), stopB = s.addRunner(b);
    s.show(a.el); s.show(b.el); s.run(5);
    stopA();
    const gone = a.steps, left = b.steps;
    s.run(5);
    assert.equal(a.steps, gone); assert.ok(b.steps > left);
    stopB();
    assert.equal(s.frames.size, 0); assert.equal(s.listeners.size, 0);
  });
});

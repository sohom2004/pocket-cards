import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import type { MotifId } from "@/lib/types";
import { seeded } from "./shape";

/**
 * Drawings from people's trades (an iris for a photographer, coral for a marine biologist).
 *
 * Each fills the area the text plan (fit.ts) keeps for it, in mm. The right and bottom sides of
 * that area are card edges, where a drawing may run off decisively; `l` and `t` say whether the
 * left and top are too. An inner side is next to text: nothing may be cut there, so every shape
 * ends before it.
 *
 * Contents (line):
 *    57  Plants
 *   117  Buildings
 *   161  Fine line
 *   208  Light and lens
 *   236  Food
 *   317  Sound
 *   362  Geometry
 *   437  Machines
 *   557  Children
 *   604  Land and sea
 *   695  Component
 */

interface Area { w: number; h: number; l: boolean; t: boolean }
/** `a` leads, `b` seconds. `g` is the ground behind the drawing, `d` a colour that shows on top of `a`. */
export interface Ink { a: string; b: string; g: string; d: string }
type Draw = (f: Area, ink: Ink) => ReactNode;
type P = [number, number];

const r2 = (v: number) => Math.round(v * 100) / 100;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const polar = (cx: number, cy: number, r: number, deg: number): P => [r2(cx + r * Math.cos((deg * Math.PI) / 180)), r2(cy + r * Math.sin((deg * Math.PI) / 180))];
const poly = (pts: P[], close = true) => `M${pts.map((p) => `${r2(p[0])} ${r2(p[1])}`).join("L")}${close ? "Z" : ""}`;
/** Rough brightness of a hex colour, 0 to 1. */
const luma = (hex: string) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255; };
/** Smooth closed curve through points on a wobbly circle. */
const blob = (cx: number, cy: number, rx: number, ry: number, wobble: (deg: number) => number) => poly(range(72).map((i) => { const [x, y] = polar(0, 0, wobble(i * 5), i * 5); return [cx + x * rx, cy + y * ry]; }));

/** Bottom overflow of at least `k` of the radius: a shape that stops just short of the trim, or just past it, looks like a cutting fault. */
const sink = (h: number, R: number, k: number) => r2(Math.max(R * 1.03, h - R * (1 - k)));

/** A round subject: whole in a panel, otherwise with more than a quarter of it past the card's edge. */
function round({ w, h, l, t }: Area) {
  if (l) return { R: Math.min(w, h) * 0.43, cx: r2(w / 2), cy: r2(h / 2) };
  const R = Math.min(h * (t ? 0.42 : 0.55), w * 0.6);
  return { R, cx: r2(Math.max(R * 1.03, w - R * 0.7)), cy: t ? r2(h * 0.5) : sink(h, R, 0.2) };
}
/** A round subject far larger than its area, cropped by up to three card edges. */
function huge({ w, h, t }: Area) {
  const R = t ? Math.min(h * 0.64, w * 0.88) : Math.min(h * 0.8, w * 0.62);
  return { R, cx: r2(Math.max(R * 1.03, w * 0.92)), cy: !t ? sink(h, R, 0.35) : r2(R >= h * 0.6 ? h * 0.52 : h - R * 0.6) };
}

/* ------------------------------- plants ------------------------------ */

const leafPath = (len: number, fat: number) => `M0 0C${r2(len * 0.25)} ${r2(-len * fat)} ${r2(len * 0.72)} ${r2(-len * fat * 0.9)} ${r2(len)} 0C${r2(len * 0.72)} ${r2(len * fat * 0.55)} ${r2(len * 0.25)} ${r2(len * fat * 0.6)} 0 0Z`;

function stem(from: P, bend: P, to: P) {
  const at = (t: number): P => [(1 - t) ** 2 * from[0] + 2 * t * (1 - t) * bend[0] + t * t * to[0], (1 - t) ** 2 * from[1] + 2 * t * (1 - t) * bend[1] + t * t * to[1]];
  const angle = (t: number) => { const [x1, y1] = at(Math.max(0, t - 0.02)), [x2, y2] = at(Math.min(1, t + 0.02)); return (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI; };
  return { at, angle, d: `M${r2(from[0])} ${r2(from[1])}Q${r2(bend[0])} ${r2(bend[1])} ${r2(to[0])} ${r2(to[1])}` };
}

const stems: Draw = ({ w, h }, { a, b }) => {
  const u = Math.min(w / 36, h / 50);
  const leafy = stem([w * 0.46, h + 1], [w * 0.5, h * 0.5], [w * 0.3, h * 0.1]);
  const umbel = stem([w * 0.6, h + 1], [w * 0.58, h * 0.55], [w * 0.74, h * 0.23]);
  const poppy = stem([w * 0.4, h + 1], [w * 0.36, h * 0.75], [w * 0.2, h * 0.5]);
  const grass = stem([w * 0.74, h + 1], [w * 0.8, h * 0.7], [w * 1.0, h * 0.4]);
  const small = stem([w * 0.66, h + 1], [w * 0.7, h * 0.8], [w * 0.62, h * 0.52]);
  const [ux, uy] = umbel.at(1), [px, py] = poppy.at(1), [sx, sy] = small.at(1);
  return (
    <>
      <g fill="none" stroke={a} strokeWidth={r2(0.42 * u)} strokeLinecap="round">{[leafy, umbel, poppy, grass, small].map((s, i) => <path key={i} d={s.d} />)}</g>
      {range(15).map((i) => { const t = 0.3 + i * 0.049, [x, y] = leafy.at(t), side = i % 2 ? 1 : -1; return <path key={`l${i}`} d={leafPath((8.6 - i * 0.36) * u, 0.24)} transform={`translate(${r2(x)} ${r2(y)}) rotate(${r2(leafy.angle(t) + side * 48)}) scale(1 ${side})`} fill={a} />; })}
      {range(13).map((i) => { const deg = -168 + i * 13, len = (i % 2 ? 5.4 : 7) * u, [x, y] = polar(ux, uy, len, deg); return <g key={`u${i}`}><path d={`M${r2(ux)} ${r2(uy)}L${x} ${y}`} stroke={a} strokeWidth={r2(0.24 * u)} /><circle cx={x} cy={y} r={r2((i % 2 ? 0.75 : 1) * u)} fill={b} /></g>; })}
      {range(6).map((i) => <path key={`p${i}`} d={leafPath(5.6 * u, 0.44)} transform={`translate(${r2(px)} ${r2(py)}) rotate(${i * 60 - 20})`} fill={b} opacity={i % 2 ? 0.75 : 1} />)}
      <circle cx={r2(px)} cy={r2(py)} r={r2(1.3 * u)} fill={a} />
      {range(13).map((i) => { const t = 0.5 + i * 0.041, [x, y] = grass.at(t), side = i % 2 ? 1 : -1; return <path key={`g${i}`} d={leafPath(3.2 * u, 0.3)} transform={`translate(${r2(x)} ${r2(y)}) rotate(${r2(grass.angle(t) + side * 26)})`} fill={a} opacity={0.7} />; })}
      {range(9).map((i) => <circle key={`s${i}`} cx={r2(sx + ((i * 7) % 5 - 2) * 0.9 * u)} cy={r2(sy + (Math.floor(i / 3) - 0.6) * 1.5 * u)} r={r2(0.8 * u)} fill={i % 3 ? b : a} />)}
    </>
  );
};

const leaf: Draw = ({ w, h, t: tall }, { a, b }) => {
  const s = stem([w * 0.98, h * 1.04], [w * 0.5, h * 0.72], [w * 0.4, h * (tall ? -0.05 : 0.1)]);
  return (
    <>
      {range(13).map((i) => {
        const t = 0.06 + i * 0.073, [x, y] = s.at(t), side = i % 2 ? 1 : -1, dir = s.angle(t) + side * 56;
        const want = Math.min(w, h) * (0.58 - 0.3 * t);
        // A leaf towards the text stops short of it.
        const reach = Math.cos((dir * Math.PI) / 180);
        const rise = Math.sin((dir * Math.PI) / 180);
        const len = Math.min(want, reach < 0 ? (x - 1.6) / -reach : want, rise < 0 && !tall ? (y - 1.2) / -rise : want);
        return <path key={i} d={leafPath(len, 0.25)} transform={`translate(${r2(x)} ${r2(y)}) rotate(${r2(dir)}) scale(1 ${side})`} fill={i % 4 === 1 ? b : a} />;
      })}
      <path d={s.d} fill="none" stroke={a} strokeWidth={0.6} />
    </>
  );
};

const bloom: Draw = (f, { a, b }) => {
  const { R, cx, cy } = huge(f);
  return (
    <>
      {range(14).map((i) => <path key={i} d={leafPath(R * 0.99, 0.2)} transform={`translate(${cx} ${cy}) rotate(${r2((i * 360) / 14)})`} fill={a} opacity={i % 2 ? 0.55 : 0.95} />)}
      {range(10).map((i) => <path key={`i${i}`} d={leafPath(R * 0.58, 0.24)} transform={`translate(${cx} ${cy}) rotate(${i * 36 + 12})`} fill={b} opacity={0.9} />)}
      <circle cx={cx} cy={cy} r={r2(R * 0.17)} fill={a} />
    </>
  );
};

/* ------------------------------ buildings ----------------------------- */

const arches: Draw = ({ w, h }, { a, b }) => {
  const R = Math.min(w * 0.4, h * 0.42), cx = w * 0.5, top = h * 0.1;
  return range(6).map((i) => { const r = R * (1 - i * 0.155), y = top + R + i * R * 0.05; return <path key={i} d={`M${r2(cx - r)} ${r2(h + 1)}V${r2(y)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(cx + r)} ${r2(y)}V${r2(h + 1)}`} fill={i === 5 ? b : "none"} stroke={i === 5 ? "none" : a} strokeWidth={i ? 0.45 : 0.9} />; });
};

const plan: Draw = ({ w, h }, { a, b }) => {
  const x0 = w * 0.07, x1 = w * 0.46, x2 = w * 0.74, y0 = h * 0.12, y1 = h * 0.46, y2 = h * 0.88, door = Math.min(w, h) * 0.17;
  return (
    <>
      <path d={poly([[x1, y0], [w + 1, y0], [w + 1, y1], [x1, y1]])} fill={b} opacity={0.28} />
      <g fill="none" stroke={a} strokeWidth={1.15} strokeLinecap="square">
        <path d={`M${r2(w + 1)} ${r2(y0)}H${r2(x0)}V${r2(y2)}H${r2(x0 + w * 0.2)}M${r2(x0 + w * 0.2 + door)} ${r2(y2)}H${r2(w + 1)}`} />
        <path d={`M${r2(x1)} ${r2(y0)}V${r2(y1 - door)}M${r2(x0)} ${r2(y1)}H${r2(x1 * 0.75)}M${r2(x1)} ${r2(y1)}H${r2(x2)}V${r2(y2 - door * 1.1)}`} />
      </g>
      <g fill="none" stroke={a} strokeWidth={0.24}>
        <path d={`M${r2(x1)} ${r2(y1 - door)}H${r2(x1 - door)}A${r2(door)} ${r2(door)} 0 0 0 ${r2(x1)} ${r2(y1)}`} />
        <path d={`M${r2(x0 + w * 0.2)} ${r2(y2)}V${r2(y2 - door)}A${r2(door)} ${r2(door)} 0 0 1 ${r2(x0 + w * 0.2 + door)} ${r2(y2)}`} />
        {range(8).map((i) => <path key={i} d={`M${r2(x2 + 1.4 + i * w * 0.045)} ${r2(y1 + h * 0.06)}V${r2(y1 + h * 0.2)}`} />)}
        <path d={`M${r2(x1 + w * 0.05)} ${r2(y0 - h * 0.05)}H${r2(w + 1)}M${r2(x1 + w * 0.05)} ${r2(y0 - h * 0.065)}v${r2(h * 0.03)}M${r2(x0)} ${r2(y2 + h * 0.05)}H${r2(w + 1)}M${r2(x0)} ${r2(y2 + h * 0.035)}v${r2(h * 0.03)}M${r2(x2)} ${r2(y2 + h * 0.035)}v${r2(h * 0.03)}`} />
      </g>
      {range(3).map((i) => <rect key={`c${i}`} x={r2(x1 + w * 0.1 + i * w * 0.19)} y={r2(y0 + h * 0.12)} width={1.3} height={1.3} fill={a} />)}
    </>
  );
};

/** Slabs of concrete in raking light. */
const planes: Draw = ({ w, h }, { a, b }) => (
  <>
    <path d={poly([[w * 0.04, h + 1], [w * 0.04, h * 0.6], [w * 0.5, h * 0.44], [w * 0.5, h + 1]])} fill={a} opacity={0.55} />
    <path d={poly([[w * 0.5, h + 1], [w * 0.5, h * 0.16], [w + 1, h * 0.09], [w + 1, h + 1]])} fill={a} />
    <path d={poly([[w * 0.04, h * 0.6], [w * 0.5, h * 0.44], [w * 0.5, h * 0.52], [w * 0.04, h * 0.9]])} fill={b} />
    <path d={poly([[w * 0.5, h + 1], [w * 0.5, h * 0.62], [w + 1, h * 0.36], [w + 1, h + 1]])} fill="#000000" opacity={0.2} />
    <path d={poly([[w * 0.68, h + 1], [w * 0.68, h * 0.76], [w * 0.86, h * 0.71], [w * 0.86, h + 1]])} fill={b} />
  </>
);

const gables: Draw = ({ w, h, l }, { a, d }) => {
  const house = (x: number, y: number, W: number, roof: number, fill: string, o = 1) => <path d={poly([[x, h + 1], [x, y + roof], [x + W / 2, y], [x + W, y + roof], [x + W, h + 1]])} fill={fill} opacity={o} />;
  const win = (x: number, y: number) => <rect x={r2(x)} y={r2(y)} width={r2(w * 0.07)} height={r2(w * 0.1)} fill={d} />;
  return <>{house(w * 0.5, h * 0.14, w * 0.62, h * 0.24, a, 0.5)}{house(w * (l ? -0.06 : 0.02), h * 0.46, w * (l ? 0.5 : 0.42), h * 0.15, a, 0.75)}{house(w * 0.3, h * 0.36, w * 0.48, h * 0.18, a)}{win(w * 0.42, h * 0.62)}{win(w * 0.58, h * 0.62)}{win(w * 0.42, h * 0.8)}{win(w * 0.58, h * 0.8)}{win(w * 0.13, h * 0.7)}{win(w * 0.87, h * 0.5)}</>;
};

/* ------------------------------ fine line ----------------------------- */

const rosette: Draw = (f, { a, b }) => {
  const { R, cx, cy } = round(f);
  return range(36).map((i) => <ellipse key={i} cx={cx} cy={cy} rx={r2(R)} ry={r2(R * 0.44)} transform={`rotate(${i * 5} ${cx} ${cy})`} fill="none" stroke={i % 6 ? a : b} strokeWidth={0.15} opacity={0.85} />);
};

/** Interleaved waves, as engraved on share certificates. Runs off the top and bottom. */
const engraving: Draw = ({ w, h, l, t }, { a, b }) => {
  const x0 = l ? -w * 0.18 : w * 0.17, n = l ? 40 : 30, dx = (w * (l ? 1.2 : 1.12) - x0) / n;
  // Under other text the sheet ends in a sweep instead of a straight cut.
  const top = (j: number) => (t ? -1 : h * (0.05 + 0.3 * (1 - j / n) ** 2));
  return range(n).map((j) => <path key={j} d={poly(range(41).map((k): P => { const y = top(j) + (k / 40) * (h + 1 - top(j)); return [x0 + j * dx + w * 0.085 * Math.sin((y / h) * 9.4 + j * 0.21) + w * 0.05 * Math.sin((y / h) * 18.8 - j * 0.33), y]; }), false)} fill="none" stroke={j % 7 === 3 ? b : a} strokeWidth={0.2} />);
};

const fan: Draw = ({ w, h, l }, { a, b }) => {
  const R = Math.min(w * (l ? 0.88 : 0.98), h * 0.94);
  return (
    <g fill="none" stroke={a} strokeWidth={0.32}>
      {[0.26, 0.3, 0.6, 0.64, 0.96, 1].map((k, i) => <circle key={i} cx={w} cy={h} r={r2(R * k)} stroke={i % 2 ? b : a} />)}
      {range(13).map((i) => { const [x1, y1] = polar(w, h, R * 0.3, 180 + i * 7.5), [x2, y2] = polar(w, h, R * 0.96, 180 + i * 7.5); return <path key={`l${i}`} d={`M${x1} ${y1}L${x2} ${y2}`} />; })}
      {range(12).map((i) => { const [x, y] = polar(w, h, R * 0.8, 183.75 + i * 7.5); return <circle key={`d${i}`} cx={x} cy={y} r={0.7} fill={b} stroke="none" />; })}
    </g>
  );
};

const gem: Draw = (f, { a, b }) => {
  const { R, cx, cy } = round(f);
  const ring = (k: number, off = 0) => range(8).map((i) => polar(cx, cy, R * k, i * 45 + 22.5 + off));
  const out = ring(1), mid = ring(0.74, 22.5), table = ring(0.46);
  return (
    <>
      {range(8).map((i) => <path key={i} d={poly([mid[i], table[i], table[(i + 1) % 8]])} fill={i % 3 === 0 ? b : a} opacity={0.14 + (i % 4) * 0.13} />)}
      {range(8).map((i) => <path key={`o${i}`} d={poly([out[i], out[(i + 1) % 8], mid[i]])} fill={i % 2 ? a : b} opacity={0.16 + ((i * 3) % 4) * 0.11} />)}
      <g fill="none" stroke={a} strokeWidth={0.32} strokeLinejoin="round">
        <path d={poly(out)} /><path d={poly(table)} />
        {range(8).map((i) => <path key={i} d={`${poly([out[i], mid[i], out[(i + 1) % 8]], false)}${poly([table[i], mid[i], table[(i + 1) % 8]], false)}`} />)}
      </g>
    </>
  );
};

const rings: Draw = (f, { a, b }) => {
  const { w, h, l } = f, R = Math.min(w * (l ? 0.29 : 0.42), h * 0.31), t = R * 0.13, x1 = l ? w / 2 - R * 0.47 : Math.max(R * 1.1, w - R * 1.5), y1 = h * 0.4, x2 = x1 + R * 0.95, y2 = y1 + R * 0.62;
  return <g fill="none" strokeWidth={r2(t)}><circle cx={r2(x1)} cy={r2(y1)} r={r2(R)} stroke={a} /><circle cx={r2(x2)} cy={r2(y2)} r={r2(R)} stroke={b} /><path d={`M${polar(x1, y1, R, -20).join(" ")}A${r2(R)} ${r2(R)} 0 0 1 ${polar(x1, y1, R, 35).join(" ")}`} stroke={a} /></g>;
};

/* ---------------------------- light and lens --------------------------- */

const iris: Draw = (f, { a, b }) => {
  const { R, cx, cy } = round(f), r = R * 0.9;
  return (
    <>
      {range(7).map((i) => {
        const s = 360 / 7, t = i * s, p1 = polar(cx, cy, r, t), p2 = polar(cx, cy, r, t + s), p3 = polar(cx, cy, r * 0.4, t + 108), p4 = polar(cx, cy, r * 0.4, t + 108 - s);
        return <path key={i} d={`M${p1.join(" ")}A${r2(r)} ${r2(r)} 0 0 1 ${p2.join(" ")}L${p3.join(" ")}L${p4.join(" ")}Z`} fill={i % 2 ? a : b} opacity={0.45 + (i % 4) * 0.17} />;
      })}
      <circle cx={cx} cy={cy} r={r2(R)} fill="none" stroke={a} strokeWidth={0.45} />
    </>
  );
};

/** Three prints on a table, each with the same horizon at another hour. */
const frames: Draw = ({ w, h }, { a, b }) => {
  const W = Math.min(w * 0.62, h * 0.56), H = W * 1.22;
  const print = (x: number, y: number, deg: number, k: number) => (
    <g key={k} transform={`translate(${r2(x)} ${r2(y)}) rotate(${deg})`}>
      <rect width={r2(W)} height={r2(H)} fill={k === 1 ? b : a} opacity={k ? 1 : 0.5} />
      <circle cx={r2(W * [0.7, 0.32, 0.6][k])} cy={r2(H * [0.3, 0.48, 0.4][k])} r={r2(W * [0.1, 0.17, 0.13][k])} fill={k === 1 ? a : b} />
      <path d={`M0 ${r2(H * 0.7)}C${r2(W * 0.3)} ${r2(H * 0.56)} ${r2(W * 0.55)} ${r2(H * 0.8)} ${r2(W)} ${r2(H * 0.62)}V${r2(H)}H0Z`} fill={k === 1 ? a : b} opacity={0.75} />
    </g>
  );
  return <>{print(w * 0.62, h * 0.09, 7, 0)}{print(w * 0.1, h * 0.17, -7, 1)}{print(w * 0.56, h * 0.48, 4, 2)}</>;
};

/* --------------------------------- food -------------------------------- */

const sunrise: Draw = ({ w, h, l }, { a, b }) => {
  // All rays are equally long: the full ring clears the text, or they run off every side of a panel.
  const cx = l ? w * 0.5 : w * 0.6, cy = h, reach = l ? Math.hypot(w, h) : Math.min(cx - 0.8, h * 0.94), r = l ? Math.min(w, h) * 0.3 : reach * 0.46;
  return (
    <>
      {range(17).map((i) => { const t = 180 + (i * 180) / 16; return <path key={i} d={poly([polar(cx, cy, r * 1.2, t - 2.4), polar(cx, cy, reach, t - 2.8), polar(cx, cy, reach, t + 2.8), polar(cx, cy, r * 1.2, t + 2.4)])} fill={a} />; })}
      <circle cx={r2(cx)} cy={r2(cy)} r={r2(r)} fill={b} />
    </>
  );
};

const beans: Draw = ({ w, h, t }, { a, b }) => {
  const s = Math.min(w * 0.4, h * 0.3);
  const bean = (x: number, y: number, deg: number, k: number, fill: string, line: string) => (
    <g key={`${x} ${y}`} transform={`translate(${r2(x)} ${r2(y)}) rotate(${deg})`}>
      <ellipse rx={r2(s * k)} ry={r2(s * k * 0.68)} fill={fill} />
      <path d={`M${r2(-s * k)} 0C${r2(-s * k * 0.45)} ${r2(-s * k * 0.42)} ${r2(s * k * 0.45)} ${r2(s * k * 0.42)} ${r2(s * k)} 0`} fill="none" stroke={line} strokeWidth={r2(s * k * 0.09)} />
    </g>
  );
  // The two whole beans keep the same distance from the edges; the third one clearly runs off.
  const gap = h * 0.055;
  return <>{bean(w * 0.5, t ? gap + s * 0.82 : h * 0.31, -38, 1, a, b)}{bean(w * 0.92, h * 0.55, 24, 1.05, b, a)}{bean(w * 0.5, h - gap - s * 0.75, -12, 1.07, a, b)}</>;
};

/** A round loaf, scored with an ear of wheat. */
const loaf: Draw = (f, { a, b, d }) => {
  const { R, cx, cy } = round(f), cut = (x: number, y: number, len: number, deg: number, key: string, fat = 0.2) => <path key={key} d={leafPath(R * len, fat)} transform={`translate(${r2(cx + x * R)} ${r2(cy + y * R)}) rotate(${deg})`} fill={d} />;
  return (
    <>
      <circle cx={cx} cy={cy} r={r2(R)} fill={b} />
      <circle cx={cx} cy={cy} r={r2(R * 0.94)} fill={a} />
      <g transform={`rotate(24 ${cx} ${cy})`}>
        {cut(0, 0.72, 1.42, -90, "s", 0.035)}
        {range(5).flatMap((i) => [cut(0.02, 0.36 - i * 0.21, 0.4 - i * 0.03, -42, `r${i}`), cut(-0.02, 0.36 - i * 0.21, 0.4 - i * 0.03, -138, `l${i}`)])}
      </g>
    </>
  );
};

/** Three ears of wheat. */
const wheat: Draw = ({ w, h }, { a, b }) => {
  const u = Math.min(w / 34, h / 52);
  return [[0.5, 0.3, 0.16, 0], [0.6, 0.62, 0.08, 1], [0.7, 0.8, 0.3, 0]].map(([foot, x, y, k], n) => {
    const s = stem([w * foot, h + 1], [w * (foot + x) * 0.5, h * 0.6], [w * x, h * y + 5 * u]), ink = k ? b : a;
    return (
      <g key={n}>
        <path d={s.d} fill="none" stroke={ink} strokeWidth={r2(0.6 * u)} />
        {range(12).map((i) => { const t = 1 - Math.floor(i / 2) * 0.07, side = i % 2 ? 1 : -1, [px, py] = s.at(t); return <path key={i} d={leafPath((5.6 - i * 0.06) * u, 0.3)} transform={`translate(${r2(px)} ${r2(py)}) rotate(${r2(s.angle(t) + side * 34)}) scale(1 ${side})`} fill={ink} />; })}
        <path d={leafPath(5 * u, 0.3)} transform={`translate(${s.at(1).map(r2).join(" ")}) rotate(${r2(s.angle(1))})`} fill={ink} />
      </g>
    );
  });
};

/** A bunch of grapes under a vine leaf. */
const grapes: Draw = ({ w, h }, { a, b }) => {
  const u = Math.min(w / 35, h / 55), cx = w * 0.5, r = 3.15 * u, y0 = h * 0.5 - 7 * u;
  return (
    <>
      <path d={`M${r2(cx)} ${r2(y0)}C${r2(cx)} ${r2(y0 - 7 * u)} ${r2(cx + 2 * u)} ${r2(y0 - 12 * u)} ${r2(cx + 6 * u)} ${r2(y0 - 16 * u)}`} fill="none" stroke={a} strokeWidth={r2(1.3 * u)} strokeLinecap="round" />
      <g transform={`translate(${r2(cx + 1.4 * u)} ${r2(y0 - 7.5 * u)})`}>{[-172, -128, -90, -208, -52].map((q, i) => <path key={i} d={leafPath([11.5, 11, 8.5, 8.5, 7][i] * u, 0.42)} transform={`rotate(${q})`} fill={b} />)}</g>
      {[4, 5, 4, 3, 2, 1].flatMap((n, row) => range(n).map((i) => <circle key={`${row}-${i}`} cx={r2(cx + (i - (n - 1) / 2) * r * 2.02)} cy={r2(y0 + row * r * 1.78)} r={r2(r * 0.95)} fill={a} opacity={(row * 2 + i) % 3 ? 1 : 0.72} />))}
    </>
  );
};

/** A plate between fork and knife. */
const plate: Draw = ({ w, h }, { a, b, d }) => {
  const u = Math.min((w * 0.9) / 34, (h * 0.8) / 24);
  return (
    <g transform={`translate(${r2(w * 0.5)} ${r2(h * 0.5)}) scale(${r2(u)})`}>
      <circle r={9.6} fill={a} />
      <circle r={6.6} fill="none" stroke={d} strokeWidth={0.4} />
      <path d="M-16.6-11.4V-5.4C-16.6-3.4-15.4-2.6-14.6-2.4L-15 11.4H-12.4L-12.8-2.4C-12-2.6-10.8-3.4-10.8-5.4V-11.4H-11.8V-5.6H-13.2V-11.4H-14.2V-5.6H-15.6V-11.4Z" fill={b} />
      <path d="M12.2-11.4C15.4-9.4 16.2-4.4 15.6 1H14L14.4 11.4H12.2Z" fill={b} />
    </g>
  );
};

/* -------------------------------- sound -------------------------------- */

const meter: Draw = ({ w, h }, { a, b }) => {
  const n = Math.max(6, Math.round(w / 3.6)), step = w / n;
  return range(n).map((i) => { const k = 0.2 + 0.74 * Math.abs(Math.sin(i * 1.15 + 0.6) * Math.cos(i * 0.37)); return <rect key={i} x={r2((i + 0.66) * step)} y={r2(h * (1 - k))} width={r2(step * 0.6)} height={r2(h * k + 3)} rx={r2(step * 0.3)} fill={i % 4 === 2 ? b : a} />; });
};

const vinyl: Draw = (f, { a, b }) => {
  const { R, cx, cy } = huge(f);
  return (
    <>
      <circle cx={cx} cy={cy} r={r2(R)} fill={a} />
      <g fill="none" stroke="#000000" strokeWidth={0.28} opacity={0.34}>{range(15).map((i) => <circle key={i} cx={cx} cy={cy} r={r2(R * (0.95 - i * 0.038 - (i > 6 ? 0.03 : 0)))} />)}</g>
      <path d={`M${cx} ${cy}L${polar(cx, cy, R, 196).join(" ")}A${r2(R)} ${r2(R)} 0 0 1 ${polar(cx, cy, R, 214).join(" ")}Z`} fill="#ffffff" opacity={0.16} />
      <circle cx={cx} cy={cy} r={r2(R * 0.32)} fill={b} />
      <circle cx={cx} cy={cy} r={r2(R * 0.035)} fill={a} />
    </>
  );
};

/** Rows of a signal, quiet at the sides and loud in the middle. */
const waveform: Draw = ({ w, h, l, t }, { a, b }) => {
  const rows = Math.round(h / 2.9), rnd = seeded("waveform");
  // Beside text the rows start at different points with round ends, so no edge forms there.
  return range(rows).map((j) => {
    const bumps = range(5).map(() => ({ x: 0.4 + rnd() * 0.46, s: 0.03 + rnd() * 0.06, k: rnd() }));
    const from0 = t ? 0.14 : 0.3, y0 = h * (from0 + (j / rows) * (1.06 - from0)), from = l ? -0.03 : 0.05 + 0.17 * Math.abs(Math.sin(j * 1.7));
    return <path key={j} d={poly(range(61).map((i): P => { const x = from + (i / 60) * (1.04 - from); return [w * x, y0 - h * 0.1 * bumps.reduce((s, q) => s + q.k * Math.exp(-(((x - q.x) / q.s) ** 2)), 0)]; }), false)} fill="none" stroke={j % 6 === 3 ? b : a} strokeWidth={0.42} strokeLinejoin="round" strokeLinecap="round" />;
  });
};

/** The body of a violin, its strings running up to the card's edge. */
const violin: Draw = ({ w, h, t }, { a, b, d }) => {
  const u = Math.min((w * 0.86) / 21, (h * 0.8) / 35), top = h * 0.93 - 35 * u, up = t ? -top / u - 1 : -Math.min(6, (top / u) * 0.8);
  return (
    <g transform={`translate(${r2(w * 0.5)} ${r2(top)}) scale(${r2(u)})`}>
      <path d="M0 0C5 0 8.6 2.4 8.6 6.6C8.6 9.6 7 11 6.2 12.6C5.2 14.8 5.4 17.4 6.6 19.4C8 21.4 10.4 22.8 10.4 27C10.4 32.4 6 35 0 35S-10.4 32.4-10.4 27C-10.4 22.8-8 21.4-6.6 19.4C-5.4 17.4-5.2 14.8-6.2 12.6C-7 11-8.6 9.6-8.6 6.6C-8.6 2.4-5 0 0 0Z" fill={a} />
      {[-1, 1].map((k) => <g key={k} transform={`translate(${k * 4.3} 17.4) scale(${k} 1)`}><path d="M.9-3.6C-.8-3.4-.6-1.4 0 0S.8 3.4-.9 3.6" fill="none" stroke={d} strokeWidth={0.55} strokeLinecap="round" /><circle cx={0.8} cy={-3.1} r={0.6} fill={d} /><circle cx={-0.8} cy={3.1} r={0.6} fill={d} /></g>)}
      <path d={`M-1.5 ${r2(up)}H1.5L2 11.6H-2ZM-1.7 24H1.7L1.1 32.4H-1.1Z`} fill={b} />
      <path d="M-2.7 18.8H2.7V20H-2.7Z" fill={d} />
      {[-0.9, -0.3, 0.3, 0.9].map((x) => <path key={x} d={`M${x} ${r2(up)}V24`} stroke={d} strokeWidth={0.14} />)}
    </g>
  );
};

/* ------------------------------- geometry ------------------------------ */

const tiles: Draw = ({ w, h }, { a, b }) => {
  // The grid whose cells come closest to squares of 9 to 16 mm.
  const [cols, rows] = range(5).map((i): P => [i + 2, Math.max(2, Math.round((h * (i + 2)) / w))]).filter(([c]) => w / c >= 9 || c === 2)
    .sort((x, y) => { const off = ([c, r]: P) => Math.abs(Math.log((w / c) / (h / r))) + Math.max(0, w / c - 16) * 0.05; return off(x) - off(y); })[0];
  const cell = (k: number) => {
    switch (k) {
      case 0: return <path d="M0 0H1A1 1 0 0 1 0 1Z" fill={a} />;
      case 1: return <circle cx={0.5} cy={0.5} r={0.5} fill={b} />;
      case 2: return <path d="M0 1H1V0Z" fill={a} />;
      case 3: return <><rect width={1.01} height={1.01} fill={b} /><circle cx={0.5} cy={0.5} r={0.24} fill={a} /></>;
      case 4: return <path d="M0 .5A.5 .5 0 0 1 1 .5ZM0 1A.5 .5 0 0 1 1 1Z" fill={a} />;
      case 5: return <path d="M1 1H0A1 1 0 0 1 1 0Z" fill={a} />;
      default: return <rect width={1.01} height={1.01} fill={a} />;
    }
  };
  // Tiles stretch by a few percent, so whole tiles meet every edge.
  return range(cols * rows).map((i) => { const c = i % cols, r = Math.floor(i / cols); return <g key={i} transform={`translate(${r2((c * w) / cols)} ${r2((r * h) / rows)}) scale(${r2(w / cols)} ${r2(h / rows)})`}><rect width={1.01} height={1.01} fill={i % 2 ? a : b} opacity={0.16} />{cell([0, 1, 5, 2, 3, 4, 6, 5, 1, 0, 2][(c * 4 + r * 3) % 11])}</g>; });
};

const shapes: Draw = ({ w, h, t }, { a, b }) => {
  const u = Math.min(w / 36, h / 50);
  return (
    <>
      <circle cx={r2(w * 0.5)} cy={r2(h * 0.34)} r={r2(12.5 * u)} fill={b} />
      <path d={`M${r2(w + 1)} ${r2(h * 0.5)}V${r2(h + 1)}H${r2(w * 0.12)}A${r2(w * 0.9)} ${r2(h * 0.52)} 0 0 1 ${r2(w + 1)} ${r2(h * 0.5)}Z`} fill={a} />
      {t && <path d={poly([[w - 13 * u, -1], [w + 1, -1], [w + 1, 13 * u]])} fill={a} />}
      {range(4).map((i) => <rect key={i} x={r2(w * 0.56 + i * 3.6 * u)} y={r2(h * 0.74)} width={r2(1.7 * u)} height={r2(h * 0.34)} fill={b} />)}
    </>
  );
};

const dots: Draw = ({ w, h, l }, { a, b }) => {
  const cols = Math.max(5, Math.round(w / 3.2)), rows = Math.round(h / (w / cols)), dx = w / cols, dy = h / rows;
  return range(cols * rows).map((i) => { const x = i % cols, y = Math.floor(i / cols), k = l ? 0.4 + (0.6 * (x + 1)) / cols : (x + 1) / cols, wave = 0.5 + 0.5 * Math.sin(y * 0.5 + x * 0.3); const r = dx * 0.48 * Math.pow(k, 1.1) * (0.3 + 0.7 * wave); return r < 0.16 ? null : <circle key={i} cx={r2((x + 0.5) * dx)} cy={r2((y + 0.5) * dy)} r={r2(r)} fill={(x * 7 + y * 3) % 11 === 0 ? b : a} />; });
};

const pixels: Draw = ({ w, h }, { a, b }) => {
  const cols = Math.max(5, Math.round(w / 5.4)), c = w / cols, rows = Math.ceil(h / c), rnd = seeded("pixels");
  return range(cols * rows).map((i) => { const x = i % cols, y = rows - 1 - Math.floor(i / cols), high = ((x + 1) / cols) ** 1.3 * rows * 0.98, on = y < high - 1 ? 1 : y < high + 1 ? Number(rnd() > 0.45) : 0; const tone = rnd(); return on ? <rect key={i} x={r2(x * c)} y={r2(h - (y + 1) * c)} width={r2(c + 0.03)} height={r2(c + 0.03)} fill={tone > 0.84 ? b : a} opacity={tone > 0.84 ? 1 : 0.35 + tone * 0.77} /> : null; });
};

/** Small pixel pictures, as in a game: lantern, heart, mushroom, key, cat and potion. */
const SPRITES = [
  "..bbbb..,..b..b..,.aaaaaa.,.abbbba.,.abbbba.,.abbbba.,.aaaaaa.,..aaaa..", ".bb..bb.,bbbbbbbb,bbbbbbbb,bbbbbbbb,.bbbbbb.,..bbbb..,...bb...,........", "..aaaa..,.aabbaa.,aabbbaaa,aaaaabba,aaaaabba,..bbbb..,..bbbb..,..bbbb..",
  "..bbbb..,..b..b..,..bbbb..,...bb...,...bb...,...bbb..,...bb...,...bbb..", "a......a,aa....aa,aaaaaaaa,ab.aab.a,aaaaaaaa,aaabbaaa,.aaaaaa.,........", "..aaaa..,...aa...,...aa...,..abba..,.abbbba.,abbbbbba,abbbbbba,.aaaaaa.",
].map((x) => x.split(","));
const sprites: Draw = ({ w, h }, { a, b }) => {
  const cols = w > h * 1.1 ? 3 : 2, rows = w > h * 1.1 ? 2 : 3, px = Math.min(w / (cols * 8 + (cols + 1) * 2.6), h / (rows * 8 + (rows + 1) * 2.6));
  const gx = (w - cols * 8 * px) / (cols + 1), gy = (h - rows * 8 * px) / (rows + 1);
  return SPRITES.map((art, n) => (
    <g key={n} transform={`translate(${r2(gx + (n % cols) * (8 * px + gx))} ${r2(gy + Math.floor(n / cols) * (8 * px + gy))}) scale(${r2(px)})`}>
      {art.flatMap((line, y) => [...line].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={c === "a" ? a : b} shapeRendering="crispEdges" />)))}
    </g>
  ));
};

/** Quarter discs in a corner. Nothing round above them: a dot there turns the shape into a head and shoulders. */
const quarter: Draw = ({ w, h, l }, { a, b }) => {
  const R = Math.min(w * (l ? 0.88 : 0.97), h * 0.86);
  return <><circle cx={w} cy={h} r={r2(R)} fill={a} opacity={0.45} /><circle cx={w} cy={h} r={r2(R * 0.7)} fill={a} /><circle cx={w} cy={h} r={r2(R * 0.34)} fill={b} /></>;
};

const stripes: Draw = ({ w, h, t }, { a, b }) => {
  const n = 6, step = w / (n - 0.4), slope = w * 0.62;
  // Under other text each bar ends at its own height, like a signal.
  return range(n + 4).map((i) => { const k = t ? 1.02 : Math.max(0.3, 0.93 - ((i * 3) % 5) * 0.11), y = h * (1 - k), x = i * step + 0.2, W = step * 0.52 - 0.2; return <path key={i} d={poly([[x, h + 0.5], [x + W, h + 0.5], [x + W + slope * k, y], [x + slope * k, y]])} fill={i % 4 === 1 ? b : a} />; });
};

const weave: Draw = ({ w, h }, { a, b }) => {
  const cols = Math.max(2, Math.round(w / 11)), rows = Math.max(2, Math.round(h / (w / cols)));
  return range(cols * rows).map((i) => { const c = i % cols, r = Math.floor(i / cols), up = (c + r) % 2; return <g key={i} transform={`translate(${r2((c * w) / cols)} ${r2((r * h) / rows)}) scale(${r2(w / cols)} ${r2(h / rows)})`}>{range(4).map((k) => <rect key={k} x={up ? k * 0.25 + 0.045 : 0} y={up ? 0 : k * 0.25 + 0.045} width={up ? 0.16 : 1} height={up ? 1 : 0.16} fill={up ? a : b} />)}</g>; });
};

/* ------------------------------- machines ------------------------------ */

/** A stone viaduct in two tiers: it starts with a pier and runs off the card. */
const viaduct: Draw = ({ w, h, l }, { a, b }) => {
  const x0 = l ? -1 : w * 0.05, top = h * 0.2, mid = h * 0.46, span = Math.max(9, w * 0.36), pier = span * 0.2;
  const hole = (x: number, y: number, W: number, foot: number) => `M${r2(x)} ${r2(foot)}V${r2(y + W / 2)}A${r2(W / 2)} ${r2(W / 2)} 0 0 1 ${r2(x + W)} ${r2(y + W / 2)}V${r2(foot)}Z`;
  const small = span / 2, big = range(4).map((i) => hole(x0 + pier + i * span, mid + h * 0.06, span - pier, h + 1)), little = range(8).map((i) => hole(x0 + pier * 0.6 + i * small, top + h * 0.06, small - pier * 0.6, mid));
  return (
    <>
      <path fillRule="evenodd" d={`M${r2(x0)} ${r2(top)}H${r2(w + span * 3)}V${r2(h + 1)}H${r2(x0)}Z${little.join("")}${big.join("")}`} fill={a} />
      <path d={`M${r2(l ? -1 : x0 - 0.9)} ${r2(top - 1.1)}H${r2(w + 1)}v1.6H${r2(l ? -1 : x0 - 0.9)}ZM${r2(l ? -1 : x0 - 0.6)} ${r2(mid)}H${r2(w + 1)}v1.1H${r2(l ? -1 : x0 - 0.6)}Z`} fill={b} />
    </>
  );
};

/** Cable-stayed bridge: the deck runs off the card. */
const bridge: Draw = ({ w, h }, { a, b }) => {
  const px = w * 0.42, top = h * 0.08, deck = h * 0.7, n = 9;
  return (
    <>
      <g stroke={a} strokeWidth={0.28}>
        {range(n).map((i) => <path key={i} d={`M${r2(px)} ${r2(top + (i + 1) * h * 0.035)}L${r2(px + (w * 1.1 - px) * (1 - i / (n + 0.6)))} ${r2(deck)}`} />)}
        {range(n).map((i) => <path key={`l${i}`} d={`M${r2(px)} ${r2(top + (i + 1) * h * 0.035)}L${r2(px - (px - w * 0.05) * (1 - i / (n + 0.6)))} ${r2(deck)}`} />)}
      </g>
      <path d={poly([[px - 0.7, top], [px + 0.7, top], [px + 1.5, h * 0.86], [px - 1.5, h * 0.86]])} fill={a} />
      <path d={`M${r2(w * 0.03)} ${r2(deck)}H${r2(w + 1)}v1.7H${r2(w * 0.03)}Z`} fill={a} />
      {range(3).map((i) => <path key={`w${i}`} d={`M${r2(w * (0.2 - i * 0.05))} ${r2(h * (0.86 + i * 0.035))}H${r2(w + 1)}`} stroke={b} strokeWidth={0.6} />)}
    </>
  );
};

const pipes: Draw = ({ w, h }, { a, b }) => {
  const t = Math.min(w, h) * 0.095, g = t * 1.9;
  return range(4).map((i) => { const x = w * 0.08 + t / 2 + i * g, y = h * 0.1 + t / 2 + i * g, r = g * (4.4 - i); return <path key={i} d={`M${r2(w + t)} ${r2(y)}H${r2(x + r)}Q${r2(x)} ${r2(y)} ${r2(x)} ${r2(y + r)}V${r2(h + t)}`} fill="none" stroke={i % 2 ? b : a} strokeWidth={r2(t)} />; });
};

/** A lightning bolt in a disc. */
const bolt: Draw = (f, { a, b, d }) => {
  const { R, cx, cy } = round(f), at = (x: number, y: number): P => [cx + x * R, cy + y * R];
  return <><circle cx={cx} cy={cy} r={r2(R)} fill={a} /><path d={poly([at(0.2, -0.78), at(-0.46, 0.12), at(-0.05, 0.12), at(-0.22, 0.78), at(0.46, -0.16), at(0.05, -0.16)])} fill={b === a || Math.abs(luma(b) - luma(a)) < 0.45 ? d : b} strokeLinejoin="round" /></>;
};

/** A plug on its cable, which runs off the card. */
const plug: Draw = ({ w, h, l }, { a, b }) => {
  const u = Math.min(w / 32, h / 52), cx = w * (l ? 0.5 : 0.42), top = h * 0.14, y = top + 9 * u, end = y + 17 * u;
  return (
    <>
      {[-4.4, 4.4].map((x) => <rect key={x} x={r2(cx + (x - 1.3) * u)} y={r2(top)} width={r2(2.6 * u)} height={r2(11 * u)} rx={r2(0.9 * u)} fill={b} />)}
      <path d={`M${r2(cx - 9.6 * u)} ${r2(y)}h${r2(19.2 * u)}v${r2(6.4 * u)}c0 ${r2(5.4 * u)} ${r2(-3.4 * u)} ${r2(8.4 * u)} ${r2(-6.6 * u)} ${r2(8.4 * u)}v${r2(2.6 * u)}h${r2(-6 * u)}v${r2(-2.6 * u)}c${r2(-3.2 * u)} 0 ${r2(-6.6 * u)} ${r2(-3 * u)} ${r2(-6.6 * u)} ${r2(-8.4 * u)}Z`} fill={a} />
      <path d={`M${r2(cx)} ${r2(end - u)}C${r2(cx)} ${r2(end + (h - end) * 0.95)} ${r2(cx + w * 0.3)} ${r2(end + (h - end) * 0.95)} ${r2(w * 0.82)} ${r2(end)}S${r2(w * 0.92)} ${r2(y)} ${r2(w + 3)} ${r2(y + 2 * u)}`} fill="none" stroke={a} strokeWidth={r2(2.7 * u)} />
    </>
  );
};

/** A car's wire wheel: thick tyre, chromed rim, a few crossed spokes and a knock-off hub. */
const wheel: Draw = (f, { a, b }) => {
  const { R, cx, cy } = round(f);
  return (
    <>
      <circle cx={cx} cy={cy} r={r2(R * 0.86)} fill="none" stroke={a} strokeWidth={r2(R * 0.27)} />
      <circle cx={cx} cy={cy} r={r2(R * 0.66)} fill="none" stroke={b} strokeWidth={r2(R * 0.05)} />
      {range(20).map((i) => <path key={i} d={`M${polar(cx, cy, R * 0.16, i * 18 + (i % 2 ? 52 : -52)).join(" ")}L${polar(cx, cy, R * 0.64, i * 18).join(" ")}`} stroke={a} strokeWidth={r2(R * 0.022)} />)}
      <circle cx={cx} cy={cy} r={r2(R * 0.2)} fill={b} />
      <path d={poly([0, 60, 120, 180, 240, 300].map((q) => polar(cx, cy, R * 0.1, q)))} fill={a} />
    </>
  );
};

/** The front of a classic car, half of it past the card's edge. */
const car: Draw = ({ w, h }, { a, b, g }) => {
  const u = Math.min((w * 0.95) / 18.5, (h * 0.86) / 26);
  return (
    <g transform={`translate(${r2(w)} ${r2(h - 24.4 * u)}) scale(${r2(u)})`}>
      <path d="M-15.6 21h4.8v6h-4.8ZM10.8 21h4.8v6h-4.8Z" fill={a} />
      <path d="M-10.6 10.5C-9.4 2.6-7.4 0 0 0S9.4 2.6 10.6 10.5Z" fill={a} />
      <path d="M-8.7 9C-7.7 3.4-6.2 1.7-.5 1.7V9ZM.5 1.7C6.2 1.7 7.7 3.4 8.7 9H.5Z" fill={g} />
      <path d="M-9.4 8.6H9.4C14 9 17.6 12 17.9 16.4V21.6H-17.9V16.4C-17.6 12-14 9-9.4 8.6Z" fill={a} />
      <path d="M-4.6 12.4C-4.6 10.6 4.6 10.6 4.6 12.4L3.4 20.4H-3.4Z" fill={g} />
      {range(7).map((i) => <path key={i} d={`M${r2(-3 + i)} 11.8V20`} stroke={a} strokeWidth={0.34} />)}
      {[-11.6, 11.6].map((x) => <g key={x}><circle cx={x} cy={14.6} r={3.5} fill={b} stroke={g} strokeWidth={0.6} /><circle cx={x} cy={14.6} r={2} fill="none" stroke={g} strokeWidth={0.25} /></g>)}
      <rect x={-18.5} y={20.4} width={37} height={2.5} rx={1.2} fill={b} stroke={g} strokeWidth={0.5} />
    </g>
  );
};

/** A barber's pole with its two caps. */
const pole: Draw = ({ w, h }, { a, b, d }) => {
  const H = h * 0.76, W = Math.min(w * 0.42, H * 0.3), cx = w * 0.5, y = h * 0.12, cap = W * 0.34, x0 = cx - W / 2, y0 = y + cap * 1.5, y1 = y + H - cap * 1.5, step = W * 0.42, slope = W * 0.8;
  const band = (i: number, fill: string) => {
    // Cut by hand at the pole's two ends, so that no clip path (and no id) is needed.
    const top = y1 - i * step, at = (yy: number) => Math.min(y1, Math.max(y0, yy));
    const pts: P[] = [];
    for (const k of range(13)) pts.push([x0 + (W * k) / 12, at(top - (slope * k) / 12)]);
    for (const k of range(13).reverse()) pts.push([x0 + (W * k) / 12, at(top + step - (slope * k) / 12)]);
    return <path key={i} d={poly(pts)} fill={fill} />;
  };
  return (
    <>
      <rect x={r2(x0)} y={r2(y0)} width={r2(W)} height={r2(y1 - y0)} fill={d} />
      {range(Math.ceil((y1 - y0 + slope) / step) + 1).map((i) => (i % 4 === 0 ? band(i, a) : i % 4 === 2 ? band(i, b) : null))}
      <path d={`M${r2(x0)} ${r2(y0)}V${r2(y1)}M${r2(x0 + W)} ${r2(y0)}V${r2(y1)}`} stroke={a} strokeWidth={r2(W * 0.045)} />
      {[y + cap * 0.55, y1].map((q) => <rect key={q} x={r2(x0 - W * 0.14)} y={r2(q)} width={r2(W * 1.28)} height={r2(cap * 0.95)} rx={r2(cap * 0.28)} fill={a} />)}
      <circle cx={r2(cx)} cy={r2(y + cap * 0.1)} r={r2(W * 0.24)} fill={a} />
      <circle cx={r2(cx)} cy={r2(y1 + cap * 1.4)} r={r2(W * 0.24)} fill={a} />
    </>
  );
};

/** A kettlebell, whole. */
const kettlebell: Draw = ({ w, h }, { a, b }) => {
  const u = Math.min((w * 0.84) / 20, (h * 0.8) / 27);
  return (
    <g transform={`translate(${r2(w * 0.5)} ${r2(h * 0.5 - 13.5 * u)}) scale(${r2(u)})`}>
      <path d="M-5.6 11.5C-8.6 5.4-7.6 1.6-3.6 1.6H3.6C7.6 1.6 8.6 5.4 5.6 11.5" fill="none" stroke={a} strokeWidth={3.2} />
      <path d="M-6.4 9.8H6.4C9 12 10 14.6 10 17.4C10 21.4 8 24.8 5 27H-5C-8 24.8-10 21.4-10 17.4C-10 14.6-9 12-6.4 9.8Z" fill={a} />
      <circle cx={0} cy={18} r={4.6} fill={b} />
    </g>
  );
};

/* ------------------------------- children ------------------------------ */

const rainbow: Draw = ({ w, h, l }, { a, b }) => {
  const R = Math.min(w * (l ? 0.88 : 0.99), h * 0.92), t = R * 0.155;
  return range(4).map((i) => <circle key={i} cx={w} cy={h} r={r2(R - t * 0.5 - i * t * 1.45)} fill="none" stroke={i % 2 ? b : a} strokeWidth={r2(t)} />);
};

/** Paper cut-outs: sun, cloud, hill and a tulip. */
const cutouts: Draw = ({ w, h }, { a, b }) => {
  const u = Math.min(w / 36, h / 50), sx = Math.min(w * 0.64, w - 15 * u), sy = Math.max(h * 0.27, 16.5 * u), tx = w * 0.3, ty = h * 0.65;
  return (
    <>
      {range(12).map((i) => <path key={i} d={leafPath(5.4 * u, 0.3)} transform={`translate(${polar(sx, sy, 8.6 * u, i * 30).join(" ")}) rotate(${i * 30})`} fill={b} />)}
      <circle cx={r2(sx)} cy={r2(sy)} r={r2(7.6 * u)} fill={b} />
      <path d={`M${r2(w * 0.02)} ${r2(h + 1)}C${r2(w * 0.3)} ${r2(h * 0.74)} ${r2(w * 0.68)} ${r2(h * 0.68)} ${r2(w + 1)} ${r2(h * 0.76)}V${r2(h + 1)}Z`} fill={a} />
      <path d={`M${r2(tx)} ${r2(h * 0.94)}V${r2(ty)}`} stroke={a} strokeWidth={r2(1.1 * u)} />
      <path d={`M${r2(tx - 4.6 * u)} ${r2(ty - 6.5 * u)}l${r2(2.4 * u)} ${r2(2.6 * u)}l${r2(2.2 * u)} ${r2(-3.4 * u)}l${r2(2.2 * u)} ${r2(3.4 * u)}l${r2(2.4 * u)} ${r2(-2.6 * u)}v${r2(5 * u)}a${r2(4.6 * u)} ${r2(4.6 * u)} 0 0 1 ${r2(-9.2 * u)} 0Z`} fill={b} />
      <path d={leafPath(6.4 * u, 0.34)} transform={`translate(${r2(tx)} ${r2(h * 0.8)}) rotate(-46)`} fill={a} />
      <path d={leafPath(5.2 * u, 0.34)} transform={`translate(${r2(tx)} ${r2(h * 0.77)}) rotate(-134) scale(1 -1)`} fill={a} />
      <path d={`M${r2(w * 0.68)} ${r2(h * 0.62)}h${r2(14 * u)}a${r2(3.2 * u)} ${r2(3.2 * u)} 0 0 0 ${r2(-1.6 * u)} ${r2(-6 * u)}a${r2(4.6 * u)} ${r2(4.6 * u)} 0 0 0 ${r2(-8.6 * u)} ${r2(-1 * u)}a${r2(3.6 * u)} ${r2(3.6 * u)} 0 0 0 ${r2(-3.8 * u)} ${r2(7 * u)}Z`} fill={a} opacity={0.55} />
    </>
  );
};

/** Whole: a flower of six that has lost the side of two petals looks like a trimming fault. */
const petals: Draw = ({ w, h, t, l }, { a, b }) => {
  const R = Math.min(w * 0.44, h * 0.42), cx = r2(w * (l ? 0.5 : 0.48)), cy = r2(t || l ? h * 0.5 : h - R - h * 0.08);
  return <>{range(6).map((i) => { const [x, y] = polar(cx, cy, R * 0.55, i * 60 - 30); return <circle key={i} cx={x} cy={y} r={r2(R * 0.45)} fill={i % 2 ? b : a} opacity={0.5} />; })}<circle cx={cx} cy={cy} r={r2(R * 0.2)} fill={a} /></>;
};

const ripple: Draw = (f, { a, b }) => {
  const { R, cx, cy } = huge(f);
  return range(5).map((i) => <circle key={i} cx={r2(cx - i * R * 0.05)} cy={r2(cy + i * R * 0.06)} r={r2(R * (1 - i * 0.19))} fill={i === 4 ? b : a} opacity={i === 4 ? 1 : 0.2 + i * 0.09} />);
};

/** Two paw prints, one step behind the other. */
const paw: Draw = ({ w, h }, { a, b }) => {
  const R = Math.min(w * 0.5, h * 0.4);
  const print = (x: number, y: number, k: number, deg: number, fill: string) => (
    <g key={k} transform={`translate(${r2(x)} ${r2(y)}) rotate(${deg}) scale(${r2(R * k)})`} fill={fill}>
      <path d="M-.44 .4C-.54 .1-.26-.1 0-.1S.54 .1 .44 .4C.37 .6 .17 .5 0 .5S-.37 .6-.44 .4Z" />
      {[[-0.6, -0.12, -26], [-0.22, -0.46, -8], [0.22, -0.46, 8], [0.6, -0.12, 26]].map(([px, py, q]) => <ellipse key={px} cx={px} cy={py} rx={0.16} ry={0.23} transform={`rotate(${q} ${px} ${py})`} />)}
    </g>
  );
  return <>{print(w * 0.52, h * 0.37, 1, 14, a)}{print(w * 0.3, h * 0.8, 0.52, 4, b)}</>;
};

/* ----------------------------- land and sea ---------------------------- */

const hills: Draw = ({ w, h, l }, { a, b }) => (
  <>
    <circle cx={r2(w * 0.66)} cy={r2(h * 0.28)} r={r2(Math.min(w, h) * 0.17)} fill={b} />
    <path d={`M${l ? -2 : 0.5} ${r2(h + 0.5)}C${r2(w * 0.24)} ${r2(h * 0.5)} ${r2(w * 0.55)} ${r2(h * 0.34)} ${r2(w + 1)} ${r2(h * 0.52)}V${r2(h + 0.5)}Z`} fill={a} opacity={0.4} />
    <path d={`M${r2(w * 0.05)} ${r2(h + 0.5)}C${r2(w * 0.35)} ${r2(h * 0.6)} ${r2(w * 0.6)} ${r2(h * 0.8)} ${r2(w + 1)} ${r2(h * 0.56)}V${r2(h + 0.5)}Z`} fill={a} opacity={0.65} />
    <path d={`M${r2(w * 0.12)} ${r2(h + 0.5)}C${r2(w * 0.4)} ${r2(h * 0.82)} ${r2(w * 0.7)} ${r2(h * 0.96)} ${r2(w + 1)} ${r2(h * 0.74)}V${r2(h + 0.5)}Z`} fill={a} />
  </>
);

/** Rows of vines running down a hill to the reader, under a low sun. */
const vineyard: Draw = ({ w, h }, { a, b, d }) => {
  const from: P = [w * 0.05, h + 1], bend: P = [w * 0.34, h * 0.44], to: P = [w + 1, h * 0.5], ridge = stem(from, bend, to);
  return (
    <>
      <circle cx={r2(w * 0.68)} cy={r2(h * 0.3)} r={r2(Math.min(w, h) * 0.19)} fill={b} />
      <path d={`M${r2(w * 0.3)} ${r2(h * 0.62)}C${r2(w * 0.5)} ${r2(h * 0.36)} ${r2(w * 0.8)} ${r2(h * 0.34)} ${r2(w + 1)} ${r2(h * 0.4)}V${r2(h * 0.7)}Z`} fill={a} opacity={0.45} />
      <path d={`${ridge.d}V${r2(h + 1)}Z`} fill={a} />
      {range(9).map((i) => { const [x, y] = ridge.at(0.2 + i * 0.09), foot = w * (-0.1 + i * 0.19), k = 0.35 + i * 0.05; return i < 1 ? null : <path key={i} d={`M${r2(x)} ${r2(y + 1.1)}Q${r2(x * 0.75 + foot * 0.25)} ${r2((y + h) * 0.52)} ${r2(foot - k)} ${r2(h + 1)}H${r2(foot + k * 1.6)}Q${r2(x * 0.75 + foot * 0.25 + k)} ${r2((y + h) * 0.52)} ${r2(x + 0.25)} ${r2(y + 1.1)}Z`} fill={d} opacity={0.75} />; })}
    </>
  );
};

/** The sun on the horizon of a calm sea. */
const horizon: Draw = ({ w, h, l }, { a, b }) => {
  const y = h * 0.58, R = Math.min(w * 0.37, h * 0.34), cx = w * 0.54, n = 7, gap = (h - y) / (n - 0.45);
  return (
    <>
      <path d={`M${r2(cx - R)} ${r2(y)}A${r2(R)} ${r2(R)} 0 0 1 ${r2(cx + R)} ${r2(y)}Z`} fill={b} />
      {range(n).map((i) => { const x = l ? -2 : w * [0.06, 0.2, 0.1, 0.3, 0.16, 0.36, 0.24][i], t = gap * (0.24 + i * 0.045); return <rect key={i} x={r2(x)} y={r2(y + gap * (i + 0.3))} width={r2(w + 4 - x)} height={r2(t)} rx={r2(t / 2)} fill={a} opacity={r2(1 - i * 0.07)} />; })}
    </>
  );
};

/** Lines of equal height or depth around a summit. */
const contours: Draw = ({ w, h, l, t }, { a, b }) => {
  const cx = l ? w * 0.55 : w * 0.76, cy = t ? h * 0.52 : h * 0.66, ry = t ? h * 0.62 : h * 0.5, n = 11;
  return range(n).map((i) => {
    const k = 1 - i / (n + 0.6), wob = (d: number) => { const q = (d * Math.PI) / 180; return 1 + 0.13 * Math.sin(q * 2 + 0.6 + i * 0.12) + 0.09 * Math.sin(q * 3 - 1.1 + i * 0.09) + 0.05 * Math.sin(q * 5 + i * 0.2); };
    return <path key={i} d={blob(cx + i * w * 0.012, cy - i * h * 0.012, (l ? w * 0.8 : cx * 0.76) * k, ry * k, wob)} fill={i > n - 4 ? b : "none"} fillOpacity={0.3} stroke={i % 4 === 0 ? b : a} strokeWidth={i % 4 === 0 ? 0.55 : 0.28} />;
  });
};

/** A branching coral, grown once and scaled to its area: stout arms with rounded ends, several from one foot. */
const CORAL = (() => {
  const rnd = seeded("reef"), out: Array<{ p: P; c: P; q: P; arm: number }> = [];
  const grow = (x: number, y: number, deg: number, len: number, depth: number, arm: number) => {
    const [x2, y2] = polar(x, y, len, deg), [cx, cy] = polar(x, y, len * 0.55, deg + (rnd() - 0.5) * 34);
    out.push({ p: [x, y], c: [cx, cy], q: [x2, y2], arm });
    if (!depth) return;
    const up = (d: number) => d + (-90 - d) * 0.3;
    grow(x2, y2, up(deg - 24 - rnd() * 14), len * (0.74 + rnd() * 0.2), depth - 1, arm);
    grow(x2, y2, up(deg + 24 + rnd() * 14), len * (0.74 + rnd() * 0.2), depth - 1, arm);
  };
  [-136, -100, -70, -38].forEach((d, i) => grow((i - 1.5) * 5, 0, d, [15, 21, 18, 15][i], 3, i));
  const xs = out.map((s) => s.q[0]), ys = out.map((s) => s.q[1]);
  return { out, x0: Math.min(...xs) - 3, x1: Math.max(...xs) + 3, y0: Math.min(...ys) - 3 };
})();
const coral: Draw = ({ w, h, l }, { a, b }) => {
  const kx = (w * (l ? 1.12 : 1.24)) / (CORAL.x1 - CORAL.x0), ky = (h * 0.97) / -CORAL.y0, k = Math.min(kx, ky);
  const X = (x: number) => (l ? w / 2 - ((CORAL.x0 + CORAL.x1) / 2) * k : w * 1.24 - CORAL.x1 * k) + x * k, Y = (y: number) => h + 1 + y * Math.min(ky, k * 1.4);
  const at = ([x, y]: P) => `${r2(X(x))} ${r2(Y(y))}`;
  return CORAL.out.map((s, i) => <path key={i} d={`M${at(s.p)}Q${at(s.c)} ${at(s.q)}`} fill="none" stroke={s.arm === 2 ? b : a} strokeWidth={r2(k * 4.4)} strokeLinecap="round" />);
};

/** A swell that rises from nothing beside the text to full height at the card's edge. */
const waves: Draw = ({ w, h, l }, { a, b }) =>
  range(5).map((j) => {
    const lift = h * (0.8 - j * 0.165), from = l ? -0.4 : j * 0.045;
    const pts = range(49).map((i): P => { const x = from + (i / 48) * (1.03 - from), q = Math.min(1, Math.max(0, (x - from) / 0.75)), ramp = l ? 1 : q * q * (3 - 2 * q); return [x * w, h + 0.5 - lift * ramp - ramp * h * 0.045 * Math.sin(x * 11 + j * 1.5)]; });
    return <path key={j} d={poly([[from * w, h + 0.5], ...pts, [w * 1.03, h + 0.5]])} fill={j === 2 ? b : a} opacity={j === 2 ? 0.9 : 0.32 + j * 0.17} />;
  });

const orbits: Draw = (f, { a, b }) => {
  const { R, cx, cy } = round(f);
  return (
    <g>
      <g fill="none" stroke={a} strokeWidth={0.4}>{range(3).map((i) => <ellipse key={i} cx={cx} cy={cy} rx={r2(R)} ry={r2(R * 0.36)} transform={`rotate(${i * 60 + 12} ${cx} ${cy})`} />)}<circle cx={cx} cy={cy} r={r2(R * 0.66)} strokeWidth={0.2} /></g>
      <circle cx={cx} cy={cy} r={r2(R * 0.16)} fill={b} />
      {[[1, 12], [0.36, 162], [1, 252], [0.66, 205]].map(([k, d], i) => { const [x, y] = polar(cx, cy, R * k, d); return <circle key={i} cx={x} cy={y} r={r2(R * (0.045 + (i % 2) * 0.02))} fill={i % 2 ? b : a} />; })}
    </g>
  );
};

const timber: Draw = (f, { a, b }) => {
  const { R, cx, cy } = huge(f), rnd = seeded("timber");
  const seeds = range(17).map(() => rnd());
  return seeds.map((q, i) => { const k = 0.985 - i * 0.056 - q * 0.014; return k < 0.05 ? null : <path key={i} d={blob(cx, cy, R * k, R * k, (d) => { const t = (d * Math.PI) / 180; return 0.955 + 0.022 * Math.sin(t * 2 + 0.8) + 0.018 * Math.sin(t * 5 + 0.4) + 0.008 * Math.sin(t * 9 + i * 0.4); })} fill={i === 0 ? b : "none"} fillOpacity={0.3} stroke={a} strokeWidth={i ? 0.26 + q * 0.3 : 1.3} />; });
};

/* ------------------------------ component ------------------------------ */

const DRAW: Record<Exclude<MotifId, "logo">, Draw> = {
  stems, leaf, bloom, arches, plan, planes, gables, rosette, engraving, fan, gem, rings, iris, frames, sunrise, beans, meter, vinyl, waveform,
  tiles, shapes, dots, pixels, quarter, stripes, weave, bridge, pipes, bolt, wheel, rainbow, cutouts, petals, ripple, hills, contours, coral, waves, orbits, timber,
  loaf, wheat, grapes, vineyard, horizon, paw, sprites, plug, viaduct, car, pole, kettlebell, violin, plate,
};

/** The same drawing without lines finer than `least` mm: thinner ones break up on paper. */
const thicken = (node: ReactNode, least: number): ReactNode => Children.map(node, (x) => {
  if (!isValidElement(x)) return x;
  const { props } = x as ReactElement<{ strokeWidth?: number; children?: ReactNode }>;
  return cloneElement(x as ReactElement<{ strokeWidth?: number }>, props.strokeWidth !== undefined && props.strokeWidth < least ? { strokeWidth: least } : {}, ...(props.children ? [thicken(props.children, least)] : []));
});

/** Drawings that end before the card's edge: at its sides ("x"), above and below ("y"), both, or only above ("t"). Print does not pull these into the bleed. */
export const ENDS_BEFORE: Partial<Record<MotifId, "x" | "y" | "xy" | "t">> = {
  arches: "x", wheat: "x", violin: "x",
  beans: "y", plan: "y", rosette: "y", gem: "y", rings: "y", iris: "y", bridge: "y", bolt: "y", wheel: "y", orbits: "y", loaf: "y", plug: "y",
  pixels: "t", cutouts: "t",
  petals: "xy", grapes: "xy", paw: "xy", sprites: "xy", pole: "xy", kettlebell: "xy", plate: "xy",
};

/** `mirror`: the area is on the card's left, so its left side is the card edge and its right side faces the text. */
export function Motif({ id, w, h, l, t, a, b, g, d, mirror = false, least = 0 }: { id: Exclude<MotifId, "logo">; mirror?: boolean; least?: number } & Area & Ink) {
  const drawing = DRAW[id]?.({ w, h, l, t }, { a, b, g, d });
  return (
    <svg viewBox={`0 0 ${r2(w)} ${r2(h)}`} width="100%" height="100%" preserveAspectRatio="none" style={{ display: "block", transform: mirror ? "scaleX(-1)" : undefined }} aria-hidden focusable="false">
      {least ? thicken(drawing, least) : drawing}
    </svg>
  );
}

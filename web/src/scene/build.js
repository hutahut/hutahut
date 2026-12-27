// The yard: five huts around one well with a lid. Units are metres, +z is towards the viewer.
import * as T from 'three';
import { Kit, lin, mixc, rng } from './kit.js';
import { MAT } from './look.js';

export const HUTS = 5;
/** Clockwise from the left front. The gap in front is the way in, as in the mark. */
export const ANGLES = [-76, -128, 169, 122, 76].map((d) => d * Math.PI / 180);
/** The two in front turn a little to the way in, so every door and every window can be read from there. */
const TURN = [-.85, -.12, 0, .12, .85];
export const RING = 17.5;
/** Slabs around the well. They light one after another while the wait runs. */
export const SLABS = 24;
export const SLAB0 = 16, WELL = 8;
export const BOX = { x: -62, z: -58, w: 124, h: 124 };
export const TOP = 7.6;

const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
const vn = (x, z) => { const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v; };
export const fbm = (x, z, n = 4) => { let a = .5, s = 0; for (let i = 0; i < n; i++) { s += a * vn(x, z); x = x * 2.03 + 17; z = z * 2.03 + 9; a *= .5; } return s; };
const step = (a, b, x) => { const f = Math.min(1, Math.max(0, (x - a) / (b - a))); return f * f * (3 - 2 * f); };

/** A flat place on a low hill, a lake behind it, hills around. */
export function height(x, z) {
  const r = Math.hypot(x, z), out = step(26, 60, r), lake = step(-44, -74, z) * (1 - step(120, 190, Math.abs(x) + Math.max(0, -z - 130) * .9));
  let h = out * (fbm(x * .03 + 4, z * .03) - .42) * 5.5 + (fbm(x * .08, z * .08, 3) - .45) * .5 * step(22, 34, r);
  h -= lake * 7;
  const far = step(110, 300, Math.hypot(x * .9, z + 30)); h += far * (6 + 22 * fbm(x * .008 + 2, z * .008 + 5, 5)) * (1 - lake * .92);
  const back = step(-190, -330, z); h += back * (5 + 30 * fbm(x * .0065 + 11, z * .006, 5));
  const side = step(38, 120, Math.abs(x)) * step(80, -30, z); h += side * 7 * fbm(x * .02 + 20, z * .02);
  return h;
}

export const spot = (i) => ({ x: Math.sin(ANGLES[i]) * RING, z: Math.cos(ANGLES[i]) * RING, ry: ANGLES[i] + Math.PI + TURN[i] });
const HUES = [
  { roof: '#E9744F', wall: '#FFF3DA', trim: '#7A4E38', door: '#2BA79B' },
  { roof: '#4FA9B5', wall: '#FFEFD2', trim: '#6B4A3A', door: '#F0A93A' },
  { roof: '#F2B544', wall: '#FFF6E2', trim: '#7A4E38', door: '#4F87C9' },
  { roof: '#9C7BD0', wall: '#FFF1D6', trim: '#6B4A3A', door: '#E9744F' },
  { roof: '#62AD74', wall: '#FFF3DA', trim: '#7A4E38', door: '#D9678C' },
];

/** One hut. Its door looks to +z of its own frame. `s` is its row in the state texture. */
function hut(k, i, R) {
  const c = HUES[i], W = 6.4, D = 7.4, H = 2.7, rise = 5.9, hw = W / 2, hd = D / 2, ev = .75, over = .8; k.bld = i;
  k.box(0, -.4, 0, W + .5, .62, D + .5, '#D8C8AC', { mat: MAT.STONE });
  const wall = (o) => ({ mat: MAT.SIDING, ...o });
  k.box(0, .2, 0, W, H, D, c.wall, wall({ skip: 't' }));
  // gables, a steep triangle like the hut in the mark
  for (const s of [1, -1]) { const id = k.id(), z = s * hd, p = [[-hw, .2 + H, z], [hw, .2 + H, z], [0, .2 + H + rise, z]]; const q = s > 0 ? p : [p[1], p[0], p[2]]; const v = k.v; q.forEach((a) => k.vert(a[0], a[1], a[2], 0, 0, s, lin(c.wall), a[0], a[1], MAT.BOARD, id, 0)); k.tri(v, v + 1, v + 2); }
  // corner posts and a beam over the door
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.box(x * hw, .2, z * hd, .28, H, .28, c.trim, { mat: MAT.BOARD });
  for (const s of [1, -1]) k.box(0, .2 + H - .1, s * (hd + .06), W + .3, .26, .16, c.trim, { mat: MAT.BOARD });
  // roof, split shakes, steep, with a small kick at the eaves
  const slope = rise / hw, L = hd + over, y0 = .2 + H - slope * ev + .34, full = hw + ev, HH = rise + slope * ev; const prof = (v) => HH * (v - .13 * v * (1 - v)); const rows = Math.round(Math.hypot(full, HH) / .46);
  const id = k.id();
  for (const s of [1, -1]) k.sheet((u, v) => { const z = (u * 2 - 1) * L * -s; return [s * full * (1 - v), y0 + prof(v) - .12 * Math.cos(z / L * 1.57) * v, z]; }, rows, 4, L * 2, .46, c.roof, { id, lap: .06 });
  { const under = k.id(), uc = mixc(c.roof, '#1c1418', .55), at = (v) => y0 + prof(v) - .30; for (const s of [1, -1]) for (let j = 0; j < 6; j++) { const a = j / 6, b = (j + 1) / 6, xa = s * full * (1 - a), xb = s * full * (1 - b); k.quad([xa, at(a), -L + .06], [xa, at(a), L - .06], [xb, at(b), L - .06], [xb, at(b), -L + .06], uc, { mat: MAT.PLAIN, id: under }); } }
  k.rod([0, y0 + HH + .02, -L - .05], [0, y0 + HH + .02, L + .05], .15, mixc(c.roof, '#241a1c', .3), { seg: 6 });
  for (const z of [-L, L]) for (const s of [1, -1]) { const b = k.id(); for (let j = 0; j < 5; j++) { const p = (v) => [s * full * (1 - v), y0 + prof(v), z]; k.rod(p(j / 5), p((j + 1) / 5), .13, c.trim, { id: b, seg: 5 }); } }
  // the door and its lamp
  const open = (x, y, w, h, z, o = {}) => { const b = k.id(), f = .13, sg = Math.sign(z); const at = (a) => sg > 0 ? a : -a; k.quad([at(x - w / 2), y, z + sg * .03], [at(x + w / 2), y, z + sg * .03], [at(x + w / 2), y + h, z + sg * .03], [at(x - w / 2), y + h, z + sg * .03], '#33505a', { mat: MAT.GLASS, x: o.lit ?? 1, uv: [[x, 0], [x + w, 0], [x + w, h], [x, h]] });
    for (const [bx, by, bw, bh] of [[x, y - f, w + f * 2, f], [x, y + h, w + f * 2, f], [x - w / 2 - f / 2, y, f, h], [x + w / 2 + f / 2, y, f, h]]) k.box(at(bx), by, z + sg * .06, bw, bh, .14, c.trim, { id: b });
    for (let j = 1; j < (o.nx ?? 2); j++) k.box(at(x - w / 2 + w * j / (o.nx ?? 2)), y, z + sg * .05, .06, h, .06, c.trim, { id: b }); for (let j = 1; j < (o.ny ?? 2); j++) k.box(at(x), y + h * j / (o.ny ?? 2) - .03, z + sg * .05, w, .06, .06, c.trim, { id: b }); if (o.sill !== false) k.box(at(x), y - f - .07, z + sg * .14, w + .4, .09, .28, c.trim); };
  k.box(0, .22, hd + .05, 1.34, 2.16, .1, c.door, { mat: MAT.BOARD }); open(0, 1.35, .74, .74, hd + .08, { sill: false });
  for (const s of [-1, 1]) k.box(s * .76, .22, hd + .08, .18, 2.3, .18, c.trim); k.box(0, 2.42, hd + .08, 1.7, .2, .2, c.trim);
  k.box(0, .02, hd + .95, 2.3, .2, 1.5, '#EADBC0', { mat: MAT.STONE });
  for (const s of [-1, 1]) open(s * 2.05, 1.0, 1.05, 1.15, hd);
  open(0, 4.05, 1.15, 1.35, hd, { ny: 2 });
  for (const s of [-1, 1]) open(s * 1.6, 1.0, 1.2, 1.2, -hd); open(0, 4.0, 1.1, 1.3, -hd);
  // side windows
  for (const s of [-1, 1]) k.at(0, 0, 0, s * Math.PI / 2, () => { for (const x of [-1.8, 1.8]) open(x, 1.0, 1.1, 1.1, hw); });
  // chimney, wood pile, barrel, bench: a different side for each hut
  const sd = i % 2 ? 1 : -1; k.box(sd * 1.7, 5.2, -1.7, .95, 4.6, .95, '#D9C2A4', { mat: MAT.STONE }); k.box(sd * 1.7, 9.8, -1.7, 1.2, .22, 1.2, '#B79A7C');
  if (i !== 2) { for (let r = 0; r < 4; r++) for (let j = 0; j < 7 - r; j++) k.cyl(-sd * (hw + .55), .16 + r * .29, -2.4 + j * .3 + r * .15, .15, .15, .8, 6, R.pick(['#B98E62', '#A67B52', '#C79F73']), { rz: Math.PI / 2, top: '#E2C79B' }); }
  k.cyl(sd * (hw + .75), 0, 2.2, .42, .42, 1.0, 10, '#7A5A41', { mat: MAT.BOARD, top: '#33505a' }); for (const y of [.18, .72]) k.cyl(sd * (hw + .75), y, 2.2, .45, .45, .08, 10, '#4A5257', { noTop: true });
  k.box(-sd * 2.1, .42, hd + .62, 1.5, .1, .42, '#8A6B4C', { mat: MAT.BOARD }); for (const x of [-.6, .6]) k.box(-sd * 2.1 + x, 0, hd + .62, .12, .42, .36, '#6B523C');
  return { peak: [0, y0 + HH - .3, hd + over], chimney: [sd * 1.7, 10, -1.7] };
}

export function buildYard() {
  const k = new Kit(90000), R = rng(77), tips = [], smoke = [];
  for (let i = 0; i < HUTS; i++) { const s = spot(i); k.push(s.x, height(s.x, s.z), s.z, s.ry); const o = hut(k, i, R); tips.push(k.world(...o.peak)); smoke.push(k.world(...o.chimney)); k.pop(); }
  // the well, its kerb, and the frame that lifts the lid
  k.bld = WELL; k.cyl(0, -.1, 0, 4.3, 4.2, .34, 40, '#EADBC0', { mat: MAT.STONE, topMat: MAT.STONE }); k.cyl(0, .2, 0, 2.75, 2.6, 1.15, 32, '#D9C7A8', { mat: MAT.STONE, noTop: true });
  { const id = k.id(), n = 32, c = lin('#F3E6CC'); for (let j = 0; j < n; j++) { const a = j / n * 6.2832, b = (j + 1) / n * 6.2832, P = (r, t, y) => [Math.cos(t) * r, y, Math.sin(t) * r]; k.quad(P(2.05, b, 1.42), P(2.05, a, 1.42), P(2.78, a, 1.42), P(2.78, b, 1.42), c, { id, mat: MAT.STONE, n: [0, 1, 0] }); k.quad(P(2.78, b, 1.42), P(2.78, a, 1.42), P(2.7, a, 1.2), P(2.7, b, 1.2), c, { id }); } }
  k.cyl(0, .3, 0, 2.06, 2.06, 1.12, 28, '#3b332c', { noTop: true, mat: MAT.STONE }); k.disc(0, .62, 0, 2.05, 28, '#6a4b22', 1, { mat: MAT.GLOW, x: 1 });
  for (let j = 0; j < 3; j++) { const a = j / 3 * 6.2832 + .52, f = [Math.cos(a) * 4.0, .1, Math.sin(a) * 4.0], t = [Math.cos(a) * .26, TOP + .3, Math.sin(a) * .26]; k.rod(f, t, .17, '#A97B55', { r1: .12, seg: 7, mat: MAT.BARK }); k.cyl(f[0], .05, f[2], .34, .3, .3, 8, '#8F867A', { mat: MAT.STONE }); }
  k.cyl(0, TOP - .15, 0, .34, .34, .34, 12, '#4A5257', { mat: MAT.METAL }); k.ball(0, TOP - .62, 0, .34, .34, .16, 12, 8, '#4A5257', { mat: MAT.METAL });
  // slabs that count the wait, one lit after another
  for (let j = 0; j < SLABS; j++) { k.bld = SLAB0 + j; const a0 = (j + .07) / SLABS * 6.2832 - 1.5708, a1 = (j + .93) / SLABS * 6.2832 - 1.5708, r0 = 5.15, r1 = 6.35, y = .09, id = k.id(), col = mixc('#E9DABD', '#C9DCD2', hash(j, 3) * .6); const P = (r, a) => [-Math.cos(a) * r, y, Math.sin(a) * r]; for (let q = 0; q < 3; q++) { const a = a0 + (a1 - a0) * q / 3, b = a0 + (a1 - a0) * (q + 1) / 3; k.quad(P(r0, a), P(r0, b), P(r1, b), P(r1, a), col, { id, mat: MAT.GLOW, n: [0, 1, 0], uv: [[q, 0], [q + 1, 0], [q + 1, 1], [q, 1]] }); } }
  // lamp strings: from every gable to the top of the frame
  const wires = new Kit(6000);
  for (let i = 0; i < HUTS; i++) {
    k.bld = i; const a = tips[i], b = new T.Vector3(0, TOP + .15, 0), n = 22, P = (f) => [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f - Math.sin(f * Math.PI) * 1.35, a.z + (b.z - a.z) * f];
    for (let j = 0; j < n; j++) { const p = P(j / n), q = P((j + 1) / n), d = [q[0] - p[0], q[2] - p[2]], L = Math.hypot(...d) || 1, w = [-d[1] / L, 0, d[0] / L], id = .5, c = lin('#2b2a2e'); for (const [u, v] of [[w, 1], [[0, 1, 0], 1]]) { const s = wires.v; for (const [pt, sg] of [[p, -1], [q, -1], [q, 1], [p, 1]]) wires.vert(pt[0], pt[1], pt[2], u[0] * sg, u[1] * sg, u[2] * sg, c, .05 * v, 0, MAT.WIRE, id, 0); wires.tri(s, s + 1, s + 2); wires.tri(s, s + 2, s + 3); } }
    for (let j = 1; j < 12; j++) { const f = j / 12, p = P(f); k.cyl(p[0], p[1] - .16, p[2], .07, .07, .14, 6, '#3A3E42'); k.ball(p[0], p[1] - .30, p[2], .13, .17, .13, 9, 7, '#FFD9A0', { mat: MAT.LAMP, x: f }); }
  }
  // garden beds, fences and stones along the way in
  k.bld = 100; for (const s of [-1, 1]) for (let j = 0; j < 9; j++) { const z = 25 + j * 2.6, x = way(z) + s * (2.9 + .3 * Math.sin(j)); const y = height(x, z); k.cyl(x, y - .2, z, .10, .08, 1.15, 6, '#C79F73', { mat: MAT.BARK }); if (j < 8) { const z2 = z + 2.6, x2 = way(z2) + s * (2.9 + .3 * Math.sin(j + 1)), y2 = height(x2, z2); for (const h of [.45, .85]) k.rod([x, y + h, z], [x2, y2 + h, z2], .045, '#D9B88C', { seg: 4, mat: MAT.BARK }); } }
  for (let j = 0; j < 46; j++) { const a = R() * 6.283, r = 24 + R() * 34, x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.abs(x - way(z)) < 4 && z > 0) continue; const s = .3 + R() * .7; k.ball(x, height(x, z) + s * .1, z, s, s * .6, s * .8, 6, 4, R.pick(['#D9D6CB', '#C6C9C4', '#E6DFD0']), { shape: (a1, b1, c1) => .85 + .3 * hash(Math.round(a1 * 2), Math.round(c1 * 2 + b1)) }); }
  return { k, wires, tips, smoke };
}
/** The path from the well to the viewer: its x for a given z. */
export const way = (z) => 6.5 * step(8, 52, z) - 1.2 * Math.sin(z * .09) * step(8, 20, z);

/** The two parts that move: the lid with its chain, and what is paid out. */
export function movers() {
  const k = new Kit(6000); k.bld = 100; k.bone = 0;
  k.cyl(0, 0, 0, 2.62, 2.5, .22, 40, '#1C8F87', { mat: MAT.METAL }); k.ball(0, .2, 0, 2.45, .62, 2.45, 40, 8, '#1FA196', { mat: MAT.METAL, from: 0, to: .5 }); k.cyl(0, -.05, 0, 2.7, 2.7, .16, 40, '#E9D9AE', { mat: MAT.METAL });
  k.cyl(0, .8, 0, .5, .42, .16, 14, '#E9D9AE', { mat: MAT.METAL }); for (let j = 0; j < 4; j++) { const a = j / 4 * 6.283 + .4; k.rod([Math.cos(a) * 1.7, .58, Math.sin(a) * 1.7], [0, 2.1, 0], .05, '#4A5257', { seg: 5 }); }
  k.rod([0, 2.05, 0], [0, 6.2, 0], .05, '#4A5257', { seg: 5 });
  k.bone = 1; k.cyl(0, -.14, 0, .95, .95, .28, 34, '#E6B758', { mat: MAT.METAL, bottom: true, top: '#FFF1C9' }); k.cyl(0, .13, 0, .72, .72, .05, 28, '#F6D88C', { mat: MAT.METAL }); k.cyl(0, .17, 0, .34, .34, .05, 20, '#1C8F87', { mat: MAT.METAL });
  return k.geo('bone');
}

/** The room the visit starts in: plank walls, a lamp, and a door that opens to the yard. */
export function room() {
  const k = new Kit(4000), w = 2.5, h = 3.1, d = 4.6, q = (a, b, c, e, col, x) => k.quad(a, b, c, e, col, { mat: MAT.ROOM, x }); k.bld = 100;
  const dw = .92, dh = 2.42, wall = '#A98C6E', dark = '#7F664E';
  // front wall around the opening, side walls, back, floor, ceiling. The opening is at z = 0, the room lies on +z
  q([-w, 0, 0], [-dw, 0, 0], [-dw, h, 0], [-w, h, 0], wall, [2.4, 1.2, 1.6, 3]); q([dw, 0, 0], [w, 0, 0], [w, h, 0], [dw, h, 0], wall, [1.2, 2.4, 3, 1.6]); q([-dw, dh, 0], [dw, dh, 0], [dw, h, 0], [-dw, h, 0], wall, [.8, .8, 1.4, 1.4]);
  q([-w, 0, d], [-w, 0, 0], [-w, h, 0], [-w, h, d], dark, [4, 2, 2.6, 4]); q([w, 0, 0], [w, 0, d], [w, h, d], [w, h, 0], dark, [2, 4, 4, 2.6]); q([-w, 0, d], [w, 0, d], [w, 0, 0], [-w, 0, 0], '#7D6048', [4.5, 4.5, 2.4, 2.4]); q([-w, h, 0], [w, h, 0], [w, h, d], [-w, h, d], '#6E5138', [2.5, 2.5, 5, 5]);
  for (const s of [-1, 1]) k.box(s * (dw + .09), 0, .06, .2, dh + .12, .22, '#5B4636', { mat: MAT.ROOM, x: 1.6 }); k.box(0, dh, .06, dw * 2 + .4, .22, .22, '#5B4636', { mat: MAT.ROOM, x: 1.4 });
  for (const x of [-1.6, 1.62]) { k.box(x, 1.35, .22, 1.0, .07, .36, '#6B4E36', { mat: MAT.ROOM, x: 1.6 }); for (let j = 0; j < 3; j++) k.cyl(x - .3 + j * .3, 1.42, .22, .09, .08, .16 + j % 2 * .12, 9, ['#3E7A78', '#D9A24C', '#A8503B'][(j + (x > 0 ? 1 : 0)) % 3], { mat: MAT.ROOM, x: 1.2 }); }
  k.rod([1.62, h, .55], [1.62, 2.55, .55], .015, '#2b2a2e', { seg: 4 }); k.ball(1.62, 2.42, .55, .09, .12, .09, 12, 9, '#FFE3AE', { mat: MAT.LAMP, x: 0 }); k.cyl(1.62, 2.52, .55, .17, .07, .1, 12, '#3A3E42');
  return k.geo();
}
export function leaf() { // the door itself, hinged on its left edge
  const k = new Kit(1200), w = 1.84, h = 2.4; k.bld = 101; k.bone = 2; const c = '#2D6E72'; k.box(w / 2, .02, 0, w, h, .09, c, { mat: MAT.BOARD });
  for (const y of [.28, 1.98]) { k.box(w / 2, y, .07, w - .08, .2, .06, '#24585c', { mat: MAT.BOARD }); k.box(.42, y + .06, .11, .8, .07, .03, '#3A3E42', { mat: MAT.METAL }); }
  k.quad([.62, 1.28, .06], [1.22, 1.28, .06], [1.22, 1.88, .06], [.62, 1.88, .06], '#8fc6cf', { mat: MAT.GLASS, x: 0 }); for (const [x, y, bw, bh] of [[.92, 1.2, .76, .09], [.92, 1.87, .76, .09], [.575, 1.28, .09, .6], [1.265, 1.28, .09, .6], [.92, 1.28, .05, .6]]) k.box(x, y, .09, bw, bh, .07, '#24585c'); k.box(.92, 1.555, .09, .6, .05, .06, '#24585c');
  k.ball(1.68, 1.06, .13, .055, .055, .055, 9, 7, '#E6B758', { mat: MAT.METAL }); return k.geo('bone');
}

/** Ground colours, drawn once: meadow, worn paths, paving in rings around the well. */
export function paint(size) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'), s = size / BOX.w, R = rng(12), X = (x) => (x - BOX.x) * s, Z = (z) => (z - BOX.z) * s;
  g.fillStyle = '#93C763'; g.fillRect(0, 0, size, size);
  const blot = (n, cols, r0, r1, al) => { for (let i = 0; i < n; i++) { const x = R() * size, y = R() * size, r = (r0 + R() * (r1 - r0)) * s; const q = g.createRadialGradient(x, y, 0, x, y, r); const col = R.pick(cols); q.addColorStop(0, col + al); q.addColorStop(1, col + '00'); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); } };
  blot(420, ['#B4DA74', '#7DB95C', '#A4D06B', '#74B461', '#C6DC7C'], 3, 11, '66'); blot(900, ['#D3E08A', '#7FBC60', '#A9D270'], .6, 2.4, '55');
  // worn earth: under the huts, from every door to the well, and the way in
  g.lineCap = 'round'; const soft = (fn, w, col, a) => { for (let i = 5; i > 0; i--) { g.globalAlpha = a / 5; g.lineWidth = w * s * (.55 + i * .16); g.strokeStyle = col; g.beginPath(); fn(); g.stroke(); } g.globalAlpha = 1; };
  soft(() => { g.arc(X(0), Z(0), 11.4 * s, 0, 7); }, 6.4, '#EBCF9C', .95);
  for (let i = 0; i < HUTS; i++) { const p = spot(i); soft(() => { g.moveTo(X(p.x * .72), Z(p.z * .72)); g.lineTo(X(0), Z(0)); }, 2.3, '#EFD6A6', .95); }
  const road = () => { g.moveTo(X(0), Z(4)); for (let z = 5; z < 70; z += 1.5) g.lineTo(X(way(z)), Z(z)); }; soft(road, 4.2, '#EBCF9C', 1); soft(road, 2.6, '#F6E2B8', .7);
  // paving
  g.save(); g.translate(X(0), Z(0)); const ringOf = (r0, r1, n, cols, gap = .05) => { const off = R() * 6.28; for (let j = 0; j < n; j++) { const a0 = off + (j + gap) / n * 6.2832, a1 = off + (j + 1 - gap) / n * 6.2832; g.fillStyle = mix(R.pick(cols), R() * .2 - .1); g.beginPath(); g.arc(0, 0, (r1 - gap * 1.3) * s, a0, a1); g.arc(0, 0, (r0 + gap * 1.3) * s, a1, a0, true); g.fill(); } };
  g.fillStyle = '#C2AE8E'; g.beginPath(); g.arc(0, 0, 9.25 * s, 0, 7); g.fill(); const stone = ['#F0E2C6', '#E5D5B6', '#F7EBD2', '#DCCDB2', '#EBDCC0'];
  ringOf(4.2, 5.05, 26, stone); ringOf(6.45, 7.25, 34, stone); ringOf(7.25, 8.2, 40, stone); ringOf(8.2, 9.15, 46, stone); g.restore();
  blot(60, ['#A4D06B', '#93C763'], .3, 1.0, '66');
  return c;
  function mix(h, d) { const n = parseInt(h.slice(1), 16), f = (v) => Math.max(0, Math.min(255, Math.round(v * (1 + d)))); return `rgb(${f(n >> 16)},${f(n >> 8 & 255)},${f(n & 255)})`; }
}

export function land(n) {
  const nx = n, nz = Math.round(n * 1.1), pos = new Float32Array((nx + 1) * (nz + 1) * 3), col = new Float32Array(pos.length), idx = new Uint32Array(nx * nz * 6);
  const X = (i) => { const t = i / nx * 2 - 1; return Math.sign(t) * (Math.abs(t) * 120 + Math.pow(Math.abs(t), 3) * 420); }, Z = (j) => { const t = j / nz; return 96 - (t * 250 + Math.pow(t, 3) * 420); };
  let o = 0; for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = X(i), z = Z(j), h = height(x, z), a = fbm(x * .02, z * .02), b = fbm(x * .06 + 7, z * .06); const low = mixc('#8CC263', '#B4DA74', Math.min(1, b * 1.2)), up = mixc('#7FB98A', '#6FAFA6', Math.min(1, h / 60)); let c = mixc(low, up, Math.min(1, Math.max(0, (h - 5) / 22 + (a - .5)))); if (h < -2.2) c = mixc(c, '#C9B48C', .7); pos.set([x, h, z], o); col.set(c, o); o += 3; }
  let q = 0; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, c = a + nx + 1; idx.set([a, a + 1, c + 1, a, c + 1, c], q); q += 6; }
  const g = new T.BufferGeometry(), m = pos.length / 3, K = new Float32Array(m * 4); for (let i = 0; i < m; i++) { K[i * 4] = MAT.GROUND; K[i * 4 + 1] = .03; K[i * 4 + 2] = 100; }
  g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('aC', new T.BufferAttribute(col, 3)); g.setIndex(new T.BufferAttribute(idx, 1)); g.computeVertexNormals(); g.setAttribute('aU', new T.BufferAttribute(new Float32Array(m * 2), 2)); g.setAttribute('aK', new T.BufferAttribute(K, 4)); return g;
}
export function lake() { const k = new Kit(64); k.bld = 100; k.quad([-520, -3, -30], [520, -3, -30], [520, -3, -520], [-520, -3, -520], '#7CC8DC', { mat: MAT.WATER, n: [0, 1, 0] }); return k.geo(); }

/** Where the trees stand: never in the yard, the way in, the lake, or the view. */
export function planting(q) {
  const R = rng(5), out = { oak: [], birch: [], pine: [], bush: [], far: [] }, put = (sp, x, z, s, tint) => out[sp].push([x, height(x, z), z, R() * 6.283, s, tint]);
  const free = (x, z, pad) => Math.hypot(x, z) > 25 + pad && (z < 6 || Math.abs(x - way(z)) > 5 + pad) && height(x, z) > -2 && !out.oak.concat(out.birch, out.pine).some((t) => Math.hypot(t[0] - x, t[2] - z) < 4.2);
  for (const [sp, x, z, s] of [['oak', -30, -9, 1.25], ['birch', -27, 9, 1.1], ['birch', -30.5, 14, .95], ['birch', 28, -16, 1.15], ['birch', 32, -10, 1], ['oak', 31, 8, 1.15], ['pine', -20, -30, .95], ['pine', -26, -27, 1.1], ['pine', 17, -31, .9], ['birch', 9, -31, .9]]) put(sp, x, z, s);
  for (let i = 0; i < 1400 && out.pine.length + out.oak.length + out.birch.length < q.trees; i++) { const a = R() * 6.283, r = 28 + R() * 66, x = Math.cos(a) * r, z = Math.sin(a) * r; if (z > 24 || !free(x, z, 1)) continue; const n = fbm(x * .03 + 30, z * .03); put(n > .52 ? 'pine' : n > .43 ? 'birch' : 'oak', x, z, .8 + R() * .45); }
  for (let i = 0; i < 90; i++) { const a = R() * 6.283, r = 23.5 + R() * 34, x = Math.cos(a) * r, z = Math.sin(a) * r; if (z > 40 || (z > 6 && Math.abs(x - way(z)) < 4.4) || height(x, z) < -2) continue; put('bush', x, z, .7 + R() * .9); }
  for (let i = 0; i < q.far; i++) { const x = (R() - .5) * 560, z = -96 - R() * 250, h = height(x, z); if (h < 1 || fbm(x * .018, z * .018) < .47) continue; put('far', x, z, 1 + R() * .9); }
  return out;
}
export function grass(n) { const R = rng(8), out = []; for (let i = 0; i < n * 3 && out.length < n; i++) { const a = R() * 6.283, r = 9.6 + Math.pow(R(), .8) * 44, x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.abs(x) > 58 || z < -55 || z > 62 || height(x, z) < -2) continue; if (z > 0 && Math.abs(x - way(z)) < (z > 14 ? 3.1 : 2.4)) continue; if (r < 14.4 && R() < .93) continue; if (Array.from({ length: HUTS }, (_, i2) => spot(i2)).some((p) => Math.hypot(p.x - x, p.z - z) < 4.6 || (Math.hypot(p.x * .72 - x, p.z * .72 - z) < 3.4))) continue; out.push([x, height(x, z), z, R() * 6.283, .7 + R() * .8]); } return out; }

/** Flowers in patches of one or two colours: beside the way in, between the huts, out on the meadow. */
export function flowers(n) {
  const R = rng(21), out = [], cols = ['#FF8FB0', '#FFFFFF', '#FFD257', '#B99BEA', '#FF9A6B', '#8FC4F5']; let guard = 0;
  while (out.length < n && guard++ < 900) {
    const a = R() * 6.283, d = 13.6 + Math.pow(R(), .8) * 36, cx = Math.cos(a) * d, cz = Math.sin(a) * d, w = .9 + R() * 2.3, c = [R.pick(cols), R.pick(cols)];
    for (let j = 0, m = Math.round(w * w * 6); j < m; j++) {
      const b = R() * 6.283, r = Math.sqrt(R()) * w, x = cx + Math.cos(b) * r, z = cz + Math.sin(b) * r, q = Math.hypot(x, z);
      if (q < 14.4 || height(x, z) < -1.5 || (z > 0 && Math.abs(x - way(z)) < 3.3) || (q > 23.6 && q < 27.4) || Array.from({ length: HUTS }, (_, i) => spot(i)).some((p) => Math.hypot(p.x - x, p.z - z) < 5.4)) continue;
      out.push([x, height(x, z) + .04, z, R() * 6.283, 1.05 + R() * .75, c[R() < .75 ? 0 : 1]]);
    }
  }
  return out;
}

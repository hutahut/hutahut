// The agents in the yard: the same little people as on every page, from the same traits, as round dolls that walk.
import * as T from 'three';
import { Kit, mixc } from './kit.js';
import { MAT } from './look.js';
import { folkOf } from '../folk/look';

/** The five of the story, one for each hut, then everybody else who is about. */
export const FIVE = ['ferro', 'oda', 'lumen', 'ines', 'pell'];
export const OTHERS = ['juno', 'tansy', 'kestrel', 'wick', 'thistle', 'moss', 'sable', 'corin', 'moro', 'orrin', 'nib', 'brack', 'vesper', 'hale'];
/** Parts of one person, each on its own bone. The five also have a lantern and a cap of snow. */
const BODY = 0, HEAD = 1, LEFT = 2, RIGHT = 3, ARM = 4, PER = 5, LAMP = 0, SNOW = 1;
export const FIRST_BONE = 3, LAMP_STATE = 40;
const bodyAt = (i) => FIRST_BONE + i * PER, extraAt = (i) => FIRST_BONE + (FIVE.length + OTHERS.length) * PER + i * 2;
const INK = '#2c2430', CREAM = '#fff3da', NECK = 1.42, HIP = .56, SHOULDER = [.62, 1.36, .05];

function hat(k, l, y) { // y: the middle of the head, whose radius is 1
  const c = l.hatC, dark = mixc(c, '#2c2430', .28), h = l.hair, top = (r, from, to, col) => k.ball(0, y, 0, r, r, r, 26, 9, col, { from, to });
  switch (l.hat) {
    case 'roof': { const L = 1.0, e = 1.34, b = y + .18, t = y + 1.72, id = k.id(); top(1.05, 0, .40, h); k.slab([[-e * .74, b + .22], [e * .74, b + .22], [0, t - .22]], -L + .16, L - .16, CREAM); for (const s of [1, -1]) k.slab([[0, t], [0, t - .30], [s * (e - .06), b - .16], [s * (e + .12), b + .06]], -L, L, c, { id }); k.box(.62, y + .95, -.2, .3, .95, .3, CREAM); k.cyl(0, b + .62, L - .17, .17, .17, .05, 14, '#ffc861', { rx: Math.PI / 2 }); break; }
    case 'beanie': top(1.07, 0, .43, c); k.cyl(0, y + .10, 0, 1.13, 1.08, .34, 26, CREAM, { noTop: true }); k.cyl(0, y + .43, 0, 1.08, .98, .05, 26, CREAM); k.ball(0, y + 1.2, 0, .27, .27, .27, 14, 10, CREAM); break;
    case 'straw': k.cyl(0, y + .34, 0, 1.78, 1.70, .1, 32, c, { bottom: true }); k.cyl(0, y + .42, 0, 1.0, .95, .26, 26, dark, { noTop: true }); k.ball(0, y + .62, 0, .97, .72, .97, 24, 8, c, { from: 0, to: .5 }); top(1.03, .28, .62, h); break;
    case 'hard': k.ball(0, y + .26, 0, 1.12, .98, 1.12, 26, 9, c, { from: 0, to: .5 }); k.cyl(0, y + .20, .14, 1.26, 1.24, .09, 28, c, { bottom: true }); k.box(0, y + .9, 0, .3, .38, 1.5, dark); break;
    case 'goggles': top(1.05, 0, .46, h); k.cyl(0, y + .38, 0, 1.05, 1.0, .22, 26, INK, { noTop: true }); for (const s of [-1, 1]) { k.cyl(s * .37, y + .52, .72, .34, .34, .3, 18, c, { rx: 1.25 }); k.cyl(s * .37, y + .60, .98, .24, .24, .06, 16, '#bfe9f5', { rx: 1.25 }); } break;
    case 'phones': top(1.06, 0, .47, h); for (let j = 0; j < 12; j++) { const P = (f) => [Math.cos(f * Math.PI) * 1.14, y + .06 + Math.sin(f * Math.PI) * 1.14, 0]; k.rod(P(j / 12), P((j + 1) / 12), .1, c, { seg: 7, id: .31 }); } for (const s of [-1, 1]) k.cyl(s * 1.1, y, 0, .34, .34, .24, 18, c, { rz: -s * Math.PI / 2, bottom: true }); break;
    case 'sprout': k.rod([0, y + .92, 0], [.04, y + 1.42, 0], .07, '#5f9a48', { seg: 6 }); for (const s of [-1, 1]) { k.push(.04, y + 1.42, 0, 0, 0, s * .5); k.ball(s * .36, .1, 0, .42, .14, .24, 14, 8, s > 0 ? '#9ad66b' : '#7cc25a'); k.pop(); } break;
    case 'curls': { const id = k.id(); for (let j = 0; j < 17; j++) { const a = j * 2.4, f = (j + .5) / 17, e = f * 1.75, r = Math.sin(e) * .98, z = Math.sin(a) * r; if (z > .52 && f > .62) continue; k.ball(Math.cos(a) * r, y + .06 + Math.cos(e) * .98, z - .06, .42, .42, .42, 10, 7, h, { id: (id + j * .137) % 1 }); } break; }
    case 'bun': top(1.06, 0, .46, h); k.ball(0, y + 1.22, -.1, .42, .40, .42, 16, 10, h); k.cyl(0, y + .92, -.06, .34, .32, .12, 16, c, { noTop: true }); break;
    case 'pot': k.cyl(0, y + .34, 0, 1.12, 1.16, .92, 28, c, { top: dark }); k.cyl(0, y + 1.2, 0, 1.22, 1.22, .12, 28, dark, { bottom: true }); k.rod([1.1, y + .98, 0], [2.0, y + 1.05, 0], .1, INK, { seg: 7 }); break;
    case 'mushroom': k.ball(0, y + .24, 0, 1.5, 1.18, 1.5, 30, 9, c, { from: 0, to: .5 }); k.cyl(0, y + .17, 0, 1.36, 1.5, .1, 30, CREAM, { bottom: true, noTop: true }); for (const [a, e, r] of [[1.2, .95, .24], [2.35, .8, .19], [.25, .8, .2], [1.75, .35, .22], [3.6, .7, .22], [5, .8, .22]]) k.ball(Math.cos(a) * Math.sin(e) * 1.45, y + .24 + Math.cos(e) * 1.14, Math.sin(a) * Math.sin(e) * 1.45, r, r * .7, r, 12, 7, CREAM); break;
    case 'bucket': k.cyl(0, y + .30, 0, 1.12, .82, .84, 26, c); k.cyl(0, y + .12, 0, 1.52, 1.10, .26, 28, c, { noTop: true, bottom: true }); k.cyl(0, y + .42, 0, 1.10, 1.04, .13, 26, CREAM, { noTop: true }); break;
    case 'ears': top(1.12, 0, .52, c); for (const s of [-1, 1]) { k.push(s * .68, y + .82, 0, 0, 0, -s * .42); k.cyl(0, 0, 0, .36, .04, .66, 14, c); k.pop(); } break;
    default: top(1.07, 0, .43, c); k.push(0, y + .22, .72, 0, .16); k.cyl(0, 0, 0, .86, .84, .1, 24, dark, { bottom: true }); k.pop(); k.ball(0, y + 1.07, 0, .12, .08, .12, 10, 6, dark);
  }
}
function person(k, handle, i) {
  const l = folkOf(handle), b = bodyAt(i), skin = l.skin; k.bld = 100;
  // body, collar and the arm that hangs down
  k.bone = b + BODY; const long = l.fit === 'coat' ? .16 : 0;
  k.cyl(0, .52 - long, 0, .74 + long * .5, .60, .52 + long, 22, l.top, { noTop: true, bottom: true }); k.ball(0, 1.04, 0, .60, .52, .60, 22, 8, l.top, { from: 0, to: .5, id: .42 });
  if (l.fit === 'bib') { k.cyl(0, .50, 0, .77, .69, .38, 22, l.hatC, { noTop: true }); k.soft(0, .84, .50, .56, .40, .22, .06, l.hatC); }
  if (l.fit === 'stripes') for (const y of [.62, .86, 1.10]) { const r = .74 - (y - .52) * .28 + .02; k.cyl(0, y, 0, r, r - .03, .1, 22, l.under, { noTop: true }); }
  if (l.fit === 'coat') { k.box(0, .42, .60, .05, .82, .14, INK, { rx: -.10 }); for (const y of [.72, .98]) k.ball(-.17, y, .70 - (y - .5) * .2, .06, .06, .05, 8, 6, CREAM); }
  if (l.fit === 'scarf') { k.cyl(0, 1.28, 0, .64, .56, .24, 20, l.hatC); k.box(.26, .78, .58, .24, .58, .12, l.hatC, { rx: -.14 }); }
  k.rod([-SHOULDER[0] + .06, SHOULDER[1] - .06, 0], [-.88, .84, .12], .17, l.top, { seg: 9 }); k.ball(-.90, .78, .13, .19, .19, .19, 12, 8, skin);
  // legs from the hip
  for (const [n, s] of [[LEFT, -1], [RIGHT, 1]]) { k.bone = b + n; k.cyl(0, -.46, 0, .21, .22, .5, 12, mixc(l.top, INK, .35)); k.ball(0, -.45, .08, .27, .20, .36, 14, 8, INK, { from: 0, to: .62 }); void s; }
  // the arm that can lift a lantern
  k.bone = b + ARM; k.rod([0, 0, 0], [.20, -.56, .08], .17, l.top, { seg: 9 }); k.ball(.22, -.62, .09, .19, .19, .19, 12, 8, skin);
  // head
  k.bone = b + HEAD; const y = .98; k.ball(0, y, 0, 1, .95, .96, 30, 20, skin, { id: .77 });
  for (const s of [-1, 1]) {
    const X = s * .38, Z = .885, e = l.eyes;
    if (e === 'wide' || e === 'specs') k.ball(X, y - .04, Z - .02, .235, .27, .07, 16, 10, '#ffffff');
    if (e === 'half') k.ball(X, y - .07, Z, .17, .125, .06, 14, 8, INK); else k.ball(X + (e === 'wide' ? .02 : 0), y - .05, Z + (e === 'wide' || e === 'specs' ? .04 : 0), e === 'spark' ? .185 : .145, e === 'spark' ? .245 : .205, .06, 14, 9, INK);
    k.ball(X + .05, y + .035, Z + .068, .056, .062, .03, 8, 6, '#ffffff');
    if (e === 'specs') for (let j = 0; j < 14; j++) { const P = (f) => [X + Math.cos(f * 6.2832) * .31, y - .04 + Math.sin(f * 6.2832) * .32, Z + .02]; k.rod(P(j / 14), P((j + 1) / 14), .034, INK, { seg: 5, id: .2 }); }
    k.ball(s * .66, y - .32, .66, .15, .09, .07, 12, 7, mixc(skin, '#ff7d7d', .45), { id: .77 });
  }
  if (l.eyes === 'specs') k.rod([-.08, y - .02, .93], [.08, y - .02, .93], .03, INK, { seg: 5 });
  if (l.smile > .66) k.ball(0, y - .36, .86, .17, .13, .06, 14, 8, '#7c2f36'); else for (let j = 0; j < 7; j++) { const P = (f) => { const a = Math.PI * (1.18 + f * .64); return [Math.cos(a) * .17, y - .27 + Math.sin(a) * .13, .925 - Math.abs(f - .5) * .03]; }; k.rod(P(j / 7), P((j + 1) / 7), .032, INK, { seg: 5, id: .2 }); }
  hat(k, l, y);
}
export function people() {
  const k = new Kit(60000); [...FIVE, ...OTHERS].forEach((h, i) => person(k, h, i));
  FIVE.forEach((h, i) => {
    const e = extraAt(i); k.bone = e + LAMP; k.bld = LAMP_STATE + i;
    k.cyl(0, -.62, 0, .22, .22, .06, 14, INK, { bottom: true }); k.ball(0, -.34, 0, .21, .27, .21, 14, 9, '#ffd257', { mat: MAT.LAMP, x: 0 }); k.cyl(0, -.12, 0, .24, .10, .12, 14, INK); k.rod([0, 0, 0], [0, .16, 0], .03, INK, { seg: 5 });
    k.bone = e + SNOW; k.bld = 100; const y = .98; k.ball(0, y + .30, 0, 1.18, 1.02, 1.18, 26, 9, '#f2f8ff', { from: 0, to: .47, shape: (a, b, c) => 1 + .07 * Math.sin(a * 7 + c * 5) }); for (const [x, z, r] of [[-.7, .82, .30], [.1, 1.02, .34], [.78, .72, .28], [-.98, -.1, .3], [1.0, -.2, .32]]) k.ball(x, y + .36, z, r, r * .8, r, 12, 8, '#f2f8ff', { id: .5 });
  });
  return k.geo('bone');
}

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), TAU = Math.PI * 2, ACT = 11;
/**
 * Where everybody is at second `t`. `put(bone, matrix)` takes the parts, `on` says who holds a lit lantern or stands frozen.
 * Nobody is stored anywhere: the walks are functions of the time, so any second can be drawn on its own.
 */
export function pace({ height, spot, way, only }) {
  const P = new T.Matrix4(), Q = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), v = new T.Vector3(), s = new T.Vector3(), up = new T.Vector3(0, 1, 0), hop = FIVE.map(() => ({ last: 0, at: -9 })), tips = [];
  const set = (M, x, y, z, rx, ry, rz, k = 1) => M.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz, 'YXZ')), s.set(k, k, k));
  const ring = (r, dir, a0, speed) => (t) => { const w = speed / r, a = a0 + dir * (w * t + .55 * Math.sin(w * t * 2.2 + a0) / 2.2); return { x: Math.sin(a) * r, z: Math.cos(a) * r, ry: a + dir * Math.PI / 2, v: speed * (1 + .55 * Math.cos(w * t * 2.2 + a0)) }; };
  const road = (z0, z1, side, a0, speed) => (t) => { const L = z1 - z0, d = ((t * speed + a0 * L) % (2 * L) + 2 * L) % (2 * L), f = d < L, z = z0 + (f ? d : 2 * L - d), n = f ? 1 : -1, turn = clamp(Math.min(d % L, L - d % L) / .8), dx = (way(z + .5) - way(z - .5)); return { x: way(z) + side * n * 2.1, z, ry: (f ? 0 : Math.PI) + Math.atan(dx) + (1 - turn) * 1.2, v: speed * turn }; };
  const walks = [ring(11.9, 1, .9, 1.35), ring(11.9, 1, 3.0, 1.35), ring(11.9, 1, 5.1, 1.35), ring(25.2, -1, -.9, 1.3), road(12.6, 19.5, 1, .1, 1.1), road(13.4, 20.5, 1, 1.35, 1.2), ring(25.2, -1, 1.2, 1.3),
    ring(25.2, -1, 2.6, 1.3), ring(25.2, -1, 4.0, 1.3), ring(28, 1, -1.5, 1.4), ring(28, 1, .5, 1.4), ring(28, 1, 2.1, 1.4), ring(28, 1, 3.5, 1.4), ring(25.2, -1, 5.0, 1.3)];
  const parts = (put, i, at, y, step, o) => {
    const b = bodyAt(i), k = o.k ?? 1; set(P, at.x, y, at.z, 0, at.ry, o.roll ?? 0, k); put(b + BODY, P);
    put(b + HEAD, Q.multiplyMatrices(P, M2(set, 0, NECK, 0, o.nod ?? 0, o.look ?? 0, 0)));
    put(b + LEFT, Q.multiplyMatrices(P, M2(set, -.28, HIP, 0, step, 0, 0))); put(b + RIGHT, Q.multiplyMatrices(P, M2(set, .28, HIP, 0, -step, 0, 0)));
    put(b + ARM, Q.multiplyMatrices(P, M2(set, ...SHOULDER, o.armX ?? -step * .7, 0, o.armZ ?? .12)));
  };
  const N = new T.Matrix4(), M2 = (f, ...a) => f(N, ...a);
  return function (t, on, put, calm) {
    FIVE.forEach((h, i) => {
      const c = spot(i), a = Math.atan2(c.x, c.z), r = 8.0, x = Math.sin(a) * r, z = Math.cos(a) * r, toWell = Math.atan2(-x, -z), front = Math.atan2(5 - x, 42 - z), turn = Math.atan2(Math.sin(front - toWell), Math.cos(front - toWell));
      const light = on.light[i], ice = on.frozen[i], H = hop[i]; if (light > .5 && H.last <= .5) H.at = t; if (on.paid && !H.paid) H.at = t + i * .13; H.last = light; H.paid = on.paid;
      const j = clamp((t - H.at) / .62), up_ = calm || t < H.at ? 0 : Math.sin(j * Math.PI) * .85 * (j < 1 ? 1 : 0), idle = calm ? 0 : (1 - ice), breathe = Math.sin(t * 2.1 + i * 1.7) * .02 * idle;
      const at = { x, z, ry: toWell + turn * .72 + Math.sin(t * .5 + i * 2) * .10 * idle }, y = height(x, z) + .1 + up_ + breathe, lift = light * (1 - ice);
      parts(put, i, at, y, 0, { look: Math.sin(t * .43 + i * 2.6) * .32 * idle, nod: .05 + ice * .16 + Math.sin(t * .9 + i) * .03 * idle, roll: Math.sin(t * 1.05 + i) * .018 * idle, armX: -1.9 * lift - .5 * ice, armZ: .12 + .32 * lift - .4 * ice });
      const E = extraAt(i); /* the lantern hangs straight down from the lifted hand */
      v.set(.22, -.62, .09).applyMatrix4(N.identity().compose(new T.Vector3(...SHOULDER), new T.Quaternion().setFromEuler(new T.Euler(-1.9 * lift, 0, .12 + .32 * lift, 'YXZ')), new T.Vector3(1, 1, 1))).applyMatrix4(P);
      const hand = v.clone(); set(Q, hand.x, hand.y - .1, hand.z, 0, at.ry, Math.sin(t * 1.9 + i) * .08 * idle, lift < .02 ? .0001 : lift * 1.15); put(E + LAMP, Q);
      set(Q, at.x, y, at.z, 0, at.ry, 0, 1); Q.multiply(set(N, 0, NECK, 0, .21, 0, 0, 1)); Q.scale(s.setScalar(Math.max(.0001, ice))); put(E + SNOW, Q);
      tips[i] = { x, y: y + 4.35, z };
    });
    OTHERS.forEach((h, n) => {
      if (only && !only.includes(n)) return;
      const i = FIVE.length + n, at = walks[n](calm ? ACT + 20 : t), f = at.v * 4.3, bob = calm ? 0 : Math.abs(Math.sin(t * 4.3 + n)) * .10 * clamp(at.v), swing = calm ? .25 : Math.sin(t * 4.3 + n) * .62 * clamp(at.v / 1.2); void f;
      parts(put, i, at, height(at.x, at.z) + .05 + bob, swing, { look: Math.sin(t * .6 + n * 1.9) * .35, roll: calm ? 0 : Math.sin(t * 4.3 + n) * .045, k: .94 }); tips[i] = { x: at.x, y: height(at.x, at.z) + 4.2, z: at.z };
    });
    return tips;
  };
}

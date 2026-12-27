// Trees and grass. Crowns are clumps of real leaves laid like shingles, so light breaks on them in patches.
import { Kit, lin, mixc, rng } from './kit.js';
import { MAT } from './look.js';

function crown(k, R, cl, o = {}) {
  const ls = o.leaf ?? .55, dens = o.dens ?? 1, bend = o.sway ?? 1, cy = cl.reduce((a, c) => a + c.y, 0) / cl.length;
  for (const c of cl) {
    const id = k.id(), col = o.col, S = .80; k.sway = .25 * bend;
    k.ball(c.x, c.y, c.z, c.r * S, (c.ry ?? c.r * .8) * S, c.r * S, 9, 6, mixc(col, o.deep ?? '#1d2b33', .34), { id, mat: MAT.PLAIN });
    const n = Math.round(14 * c.r * c.r / (ls * ls) * .62 * dens), gold = Math.PI * (3 - Math.sqrt(5)), c0 = lin(col), c1 = lin(o.tip ?? mixc(col, '#ffe9a0', .28));
    for (let i = 0; i < n; i++) {
      const y = 1 - (i + .5) / n * (o.cut ?? 1.72), rr = Math.sqrt(Math.max(0, 1 - y * y)), a = i * gold + c.x, nx = Math.cos(a) * rr, ny = y, nz = Math.sin(a) * rr, ry = c.ry ?? c.r * .8;
      const px = c.x + nx * c.r * .97, py = c.y + ny * ry * .97, pz = c.z + nz * c.r * .97;
      // hang direction: down the surface, kicked sideways
      let tx = -nx * ny, ty = 1 - ny * ny, tz = -nz * ny; const L = Math.hypot(tx, ty, tz) || 1; tx /= -L; ty /= -L; tz /= -L; if (Math.abs(ny) > .97) { tx = Math.cos(a); ty = 0; tz = Math.sin(a); }
      const jt = (R() - .5) * 1.1; let sx = ny * tz - nz * ty, sy = nz * tx - nx * tz, sz = nx * ty - ny * tx;
      const dx = tx * Math.cos(jt) + sx * Math.sin(jt), dy = ty * Math.cos(jt) + sy * Math.sin(jt), dz = tz * Math.cos(jt) + sz * Math.sin(jt); sx = ny * dz - nz * dy; sy = nz * dx - nx * dz; sz = nx * dy - ny * dx;
      const l = ls * (.75 + R() * .7), w = l * (o.slim ?? .36), k0 = .16 + R() * .22, f = Math.min(1, Math.max(0, (py - cy) / (c.r * 1.6) * .5 + .45 + (R() - .5) * .35)), cc = [0, 1, 2].map((j) => c0[j] + (c1[j] - c0[j]) * f), q = R();
      let gx = px - c.x * .35, gy = (py - cy) * 1.2 + .4, gz = pz - c.z * .35; const gl = Math.hypot(gx, gy, gz); gx = gx / gl * .5 + nx * .6; gy = gy / gl * .5 + ny * .6; gz = gz / gl * .5 + nz * .6;
      k.sway = (.5 + R() * .8) * bend; const P = (u, v, h) => [px + dx * u + sx * v + nx * h, py + dy * u + sy * v + ny * h, pz + dz * u + sz * v + nz * h], s = k.v;
      for (const p of [P(-l * .46, 0, .02), P(-l * .08, w, k0 * l * .4), P(l * .74, 0, k0 * l + .05), P(-l * .08, -w, k0 * l * .4)]) k.vert(p[0], p[1], p[2], gx, gy, gz, cc, 0, 0, MAT.LEAF, id, q);
      k.tri(s, s + 1, s + 2); k.tri(s, s + 2, s + 3);
    }
  }
  k.sway = 0;
}
function limb(k, pts, r0, r1, col) { const id = k.id(); for (let i = 0; i < pts.length - 1; i++) { const f = i / (pts.length - 1), g = (i + 1) / (pts.length - 1); k.rod(pts[i], pts[i + 1], r0 + (r1 - r0) * f, col, { r1: r0 + (r1 - r0) * g, seg: 6, mat: MAT.BARK, id }); } }

/** Every kind of tree in a few shapes. `lod` thins the leaves. */
export function trees(lod = 1) {
  const out = {}, make = (name, fn, n = 3) => { out[name] = Array.from({ length: n }, (_, i) => { const k = new Kit(3000), R = rng(name.length * 991 + i * 77 + 5); fn(k, R, i); return k.geo('sway'); }); };
  make('oak', (k, R, i) => {
    const H = 2.4, cl = [], n = 6 + i; limb(k, [[0, -.3, 0], [.1, 1.2, .05], [-.1, H, 0]], .42, .30, '#6B5648');
    for (let j = 0; j < n; j++) { const a = j / n * 6.283 + R() * .5, r = 1.9 + R() * .9, y = 3.7 + R() * 1.1; cl.push({ x: Math.cos(a) * r, y, z: Math.sin(a) * r, r: 1.55 + R() * .4, ry: 1.2 + R() * .2 }); limb(k, [[-.1, H, 0], [Math.cos(a) * r * .5, H + .9, Math.sin(a) * r * .5], [Math.cos(a) * r * .8, y, Math.sin(a) * r * .8]], .2, .09, '#6B5648'); }
    cl.push({ x: .2, y: 5.4, z: 0, r: 2.0, ry: 1.45 }, { x: -.9, y: 4.9, z: .8, r: 1.6, ry: 1.2 });
    crown(k, R, cl, { col: '#6DB95C', tip: '#CBE879', deep: '#2f6b4c', leaf: .50, dens: lod });
  });
  make('birch', (k, R, i) => {
    const H = 7.4 + i, cl = []; limb(k, [[0, -.3, 0], [.12, H * .4, .06], [-.12, H * .75, 0], [.05, H, .05]], .20, .07, '#E6E0D6');
    for (let j = 0; j < 8; j++) { const y = H * (.36 + .08 * j) + R() * .5, a = R() * 6.283, r = (1.25 - Math.abs(j - 3) * .12) * (.5 + R() * .6); cl.push({ x: Math.cos(a) * r, y, z: Math.sin(a) * r, r: .85 + R() * .35, ry: 1.05 + R() * .3 }); if (j < 6) limb(k, [[0, y - 1.1, 0], [Math.cos(a) * r * .8, y, Math.sin(a) * r * .8]], .07, .03, '#CFC6BA'); }
    crown(k, R, cl, { col: '#F2A85C', tip: '#FFDB86', deep: '#a5633c', leaf: .34, slim: .42, dens: lod * .85, sway: 1.6 });
  });
  make('pine', (k, R, i) => {
    const H = 11 + i * 2.4, cl = [], n = 8; limb(k, [[0, -.5, 0], [0, H * .5, 0], [0, H, 0]], .38, .07, '#6B4A3E');
    for (let j = 0; j < n; j++) { const f = j / (n - 1); cl.push({ x: (R() - .5) * .4, y: H * (.2 + .78 * f), z: (R() - .5) * .4, r: (1 - f) * 2.3 + .4, ry: H * .085 }); }
    crown(k, R, cl, { col: '#3F9A78', tip: '#8FD08A', deep: '#1f5f58', leaf: .62, dens: lod * .72, cut: 1.35, sway: .7 });
  });
  make('bush', (k, R, i) => { crown(k, R, [{ x: 0, y: .55, z: 0, r: .75, ry: .6 }, { x: .6, y: .42, z: .15, r: .55, ry: .46 }, { x: -.5, y: .4, z: -.2, r: .55, ry: .45 }].slice(0, 2 + (i > 0)), { col: '#66B264', tip: '#BFE27C', deep: '#2f6b4c', leaf: .26, dens: lod * .9, sway: .5 }); });
  make('far', (k, R, i) => {
    const pine = Array.from({ length: 7 }, (_, j) => ({ x: 0, y: 1.6 + j * 1.55, z: 0, r: 2.5 * (1 - j / 7.4), ry: 1.5 })), round = [{ x: 0, y: 2.4, z: 0, r: 2.6, ry: 2.0 }, { x: 1.9, y: 1.9, z: .4, r: 1.9, ry: 1.5 }, { x: -1.8, y: 1.8, z: -.3, r: 1.8, ry: 1.4 }];
    crown(k, R, i ? pine : round, { col: i ? '#4FA58A' : '#74BA70', tip: i ? '#8CCB94' : '#B9DC84', deep: '#2f7368', leaf: 1.3, slim: .5, dens: .6, cut: 1.4, sway: .2 });
  }, 3);
  return out;
}
/** One tuft of grass. Its colour comes from the ground under it. */
export function tuft() {
  const k = new Kit(64), R = rng(4), n = 6;
  for (let i = 0; i < n; i++) {
    const a = i / n * 6.283 + R(), h = .30 + R() * .24, w = .035, x = Math.cos(a) * .10 * R(), z = Math.sin(a) * .10 * R(), c = lin('#ffffff'), s = k.v;
    k.sway = 0; k.vert(x - Math.sin(a) * w, 0, z + Math.cos(a) * w, 0, 1, 0, c, 0, 0, MAT.GRASS, .1, 0); k.vert(x + Math.sin(a) * w, 0, z - Math.cos(a) * w, 0, 1, 0, c, 0, 0, MAT.GRASS, .1, 0);
    k.sway = 1.1; k.vert(x + Math.cos(a) * h * .42, h, z + Math.sin(a) * h * .42, 0, 1, 0, c, 0, 1, MAT.GRASS, .1, 0); k.tri(s, s + 1, s + 2);
  }
  return k.geo('sway');
}

/** One flower: five petals and a yellow middle. Its colour comes with each place it stands. */
export function bloom() {
  const k = new Kit(200); k.sway = .5; k.rod([0, -.05, 0], [0, .42, 0], .025, '#6FA94F', { seg: 3, mat: MAT.BARK });
  for (let j = 0; j < 5; j++) { const a = j / 5 * 6.283; k.ball(Math.cos(a) * .13, .45, Math.sin(a) * .13, .115, .05, .115, 6, 4, '#ffffff', { mat: MAT.GRASS }); }
  k.ball(0, .48, 0, .075, .05, .075, 6, 4, '#FFC93F', { mat: MAT.BARK }); return k.geo('sway');
}

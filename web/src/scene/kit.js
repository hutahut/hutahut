// Geometry kit: everything in the yard is built from these few shapes, straight into one buffer.
import * as T from 'three';
import { MAT } from './look.js';

const colCache = new Map();
export function lin(c) {
  if (Array.isArray(c)) return c;
  let v = colCache.get(c); if (!v) { const k = new T.Color(c); v = [k.r, k.g, k.b]; colCache.set(c, v); } return v;
}
export function mixc(a, b, f) { a = lin(a); b = lin(b); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; }
export function rng(seed) { let s = seed >>> 0 || 1; const f = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; f.r = (a, b) => a + (b - a) * f(); f.pick = a => a[Math.floor(f() * a.length)]; f.i = (a, b) => Math.floor(f.r(a, b + 1)); return f; }

const _v = new T.Vector3(), _n = new T.Vector3(), _a = new T.Vector3(), _b = new T.Vector3();

export class Kit {
  constructor(cap = 60000) { this.cap = cap; this.v = 0; this.ic = 0; this.P = new Float32Array(cap * 3); this.N = new Float32Array(cap * 3); this.C = new Float32Array(cap * 3); this.U = new Float32Array(cap * 2); this.K = new Float32Array(cap * 4); this.B = new Float32Array(cap); this.S = new Float32Array(cap); this.I = new Uint32Array(cap * 2); this.m = new T.Matrix4(); this.nm = new T.Matrix3(); this.stack = []; this.bld = 0; this.bone = 0; this.sway = 0; this._id = .1; }
  grow() { const c = this.cap * 2; for (const [k, n] of [['P', 3], ['N', 3], ['C', 3], ['U', 2], ['K', 4], ['B', 1], ['S', 1]]) { const a = new Float32Array(c * n); a.set(this[k]); this[k] = a; } this.cap = c; }
  growI() { const a = new Uint32Array(this.I.length * 2); a.set(this.I); this.I = a; }
  id() { this._id = (this._id + .137) % 1; return this._id; }
  push(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) { this.stack.push(this.m.clone()); const t = new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, 'YXZ')), typeof s === 'number' ? new T.Vector3(s, s, s) : new T.Vector3(...s)); this.m.multiply(t); this.nm.getNormalMatrix(this.m); return this; }
  pop() { this.m = this.stack.pop(); this.nm.getNormalMatrix(this.m); return this; }
  at(x, y, z, ry, fn) { this.push(x, y, z, ry); fn(this); this.pop(); return this; }
  world(x, y, z) { return new T.Vector3(x, y, z).applyMatrix4(this.m); }
  vert(x, y, z, nx, ny, nz, c, u, v, mat, id, ex) {
    if (this.v >= this.cap) this.grow(); const i = this.v++; _v.set(x, y, z).applyMatrix4(this.m); _n.set(nx, ny, nz).applyMatrix3(this.nm).normalize();
    this.P[i * 3] = _v.x; this.P[i * 3 + 1] = _v.y; this.P[i * 3 + 2] = _v.z; this.N[i * 3] = _n.x; this.N[i * 3 + 1] = _n.y; this.N[i * 3 + 2] = _n.z; this.C[i * 3] = c[0]; this.C[i * 3 + 1] = c[1]; this.C[i * 3 + 2] = c[2];
    this.U[i * 2] = u; this.U[i * 2 + 1] = v; this.K[i * 4] = mat; this.K[i * 4 + 1] = id; this.K[i * 4 + 2] = this.bld; this.K[i * 4 + 3] = ex; this.B[i] = this.bone; this.S[i] = this.sway; return i;
  }
  tri(a, b, c) { if (this.ic + 3 > this.I.length) this.growI(); this.I[this.ic++] = a; this.I[this.ic++] = b; this.I[this.ic++] = c; }
  // four corners, counter-clockwise from outside
  quad(a, b, c, d, col, o = {}) {
    col = lin(col); const mat = o.mat ?? 0, id = o.id ?? this.id(), ex = o.x ?? 0; let n = o.n;
    if (!n) { _a.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]); _b.set(d[0] - b[0], d[1] - b[1], d[2] - b[2]); _a.cross(_b).normalize(); n = [_a.x, _a.y, _a.z]; }
    const uv = o.uv || [[0, 0], [dist(a, b), 0], [dist(a, b), dist(b, c)], [0, dist(a, d)]]; const cs = o.cols ? o.cols.map(lin) : null; const p = [a, b, c, d]; const s = this.v;
    for (let i = 0; i < 4; i++) this.vert(p[i][0], p[i][1], p[i][2], n[0], n[1], n[2], cs ? cs[i] : col, uv[i][0], uv[i][1], mat, id, Array.isArray(ex) ? ex[i] : ex);
    this.tri(s, s + 1, s + 2); this.tri(s, s + 2, s + 3); return this;
  }
  // y = bottom, x/z = middle
  box(x, y, z, w, h, d, col, o = {}) {
    if (o.ry || o.rx || o.rz) { const { ry = 0, rx = 0, rz = 0 } = o; this.push(x, y, z, ry, rx, rz); this.box(0, 0, 0, w, h, d, col, { ...o, ry: 0, rx: 0, rz: 0 }); this.pop(); return this; }
    const X = w / 2, Z = d / 2, id = o.id ?? this.id(), m = o.mat ?? 0, t = o.top ?? col, tm = o.topMat ?? m, q = { mat: m, id, x: o.x ?? 0 }; const sk = o.skip || '';
    const u0 = x - X, v0 = o.v0 ?? 0;
    if (!sk.includes('f')) this.quad([x - X, y, z + Z], [x + X, y, z + Z], [x + X, y + h, z + Z], [x - X, y + h, z + Z], col, { ...q, uv: [[u0, v0], [u0 + w, v0], [u0 + w, v0 + h], [u0, v0 + h]] });
    if (!sk.includes('b')) this.quad([x + X, y, z - Z], [x - X, y, z - Z], [x - X, y + h, z - Z], [x + X, y + h, z - Z], col, { ...q, uv: [[u0, v0], [u0 + w, v0], [u0 + w, v0 + h], [u0, v0 + h]] });
    if (!sk.includes('r')) this.quad([x + X, y, z + Z], [x + X, y, z - Z], [x + X, y + h, z - Z], [x + X, y + h, z + Z], col, { ...q, uv: [[0, v0], [d, v0], [d, v0 + h], [0, v0 + h]] });
    if (!sk.includes('l')) this.quad([x - X, y, z - Z], [x - X, y, z + Z], [x - X, y + h, z + Z], [x - X, y + h, z - Z], col, { ...q, uv: [[0, v0], [d, v0], [d, v0 + h], [0, v0 + h]] });
    if (!sk.includes('t')) this.quad([x - X, y + h, z + Z], [x + X, y + h, z + Z], [x + X, y + h, z - Z], [x - X, y + h, z - Z], t, { mat: tm, id: o.topId ?? id, x: o.x ?? 0, uv: [[0, 0], [w, 0], [w, d], [0, d]] });
    if (o.under) this.quad([x - X, y, z - Z], [x + X, y, z - Z], [x + X, y, z + Z], [x - X, y, z + Z], o.under === true ? col : o.under, { mat: 0, id });
    return this;
  }
  // box with softened edges
  soft(x, y, z, w, h, d, r, col, o = {}) {
    if (o.ry || o.rx || o.rz) { const { ry = 0, rx = 0, rz = 0 } = o; this.push(x, y, z, ry, rx, rz); this.soft(0, 0, 0, w, h, d, r, col, { ...o, ry: 0, rx: 0, rz: 0 }); this.pop(); return this; }
    const id = o.id ?? this.id(), mat = o.mat ?? 0, ex = o.x ?? 0, c = lin(col); const X = w / 2, Y = h / 2, Z = d / 2; const cy = y + Y; const s0 = this.v; const seg = o.seg || 1;
    // a cube sphere squeezed into the box: 6 faces of (2+2seg) lines
    const ln = [-1]; for (let i = 0; i <= seg; i++) ln.push(-1 + 0); const st = []; for (let i = 0; i <= seg; i++) st.push([-1, i / seg]); for (let i = 0; i <= seg; i++) st.push([1, i / seg]);
    const F = [[0, 1, 2, 1], [0, 1, 2, -1], [2, 1, 0, 1], [2, 1, 0, -1], [0, 2, 1, 1], [0, 2, 1, -1]]; const H = [X, Y, Z];
    const co = (s, i, max) => { // position along an edge: straight middle, rounded ends
      const [sd, f] = st[i]; const a = (sd < 0 ? 1 - f : f) * Math.PI / 4; return [sd * (max - r), sd * Math.tan(a)]; };
    for (const [ua, va, wa, sg] of F) {
      const base = this.v; const n = st.length;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const [pu, tu] = co(0, i, H[ua]), [pv, tv] = co(0, j, H[va]); const nn = [0, 0, 0]; nn[ua] = tu; nn[va] = tv; nn[wa] = sg; const L = Math.hypot(...nn); const p = [0, 0, 0]; p[ua] = pu + nn[ua] / L * r; p[va] = pv + nn[va] / L * r; p[wa] = sg * (H[wa] - r) + nn[wa] / L * r; this.vert(x + p[0], cy + p[1], z + p[2], nn[0] / L, nn[1] / L, nn[2] / L, c, p[ua], p[va] + H[va], mat, id, ex); }
      const flip = (sg > 0) === ((ua === 0 && va === 1) || (ua === 2 && va === 0) || (ua === 1 && va === 2));
      for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = base + j * n + i, b = a + 1, e = a + n, f = e + 1; if (flip) { this.tri(a, b, f); this.tri(a, f, e); } else { this.tri(a, f, b); this.tri(a, e, f); } }
    } return this;
  }
  cyl(x, y, z, r0, r1, h, seg, col, o = {}) {
    if (o.rx || o.rz || o.ry) { const { ry = 0, rx = 0, rz = 0 } = o; this.push(x, y, z, ry, rx, rz); this.cyl(0, 0, 0, r0, r1, h, seg, col, { ...o, ry: 0, rx: 0, rz: 0 }); this.pop(); return this; }
    const id = o.id ?? this.id(), mat = o.mat ?? 0, ex = o.x ?? 0, c = lin(col), ct = lin(o.top ?? col), s = this.v; const sl = (r0 - r1) / h;
    for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a); this.vert(x + ca * r0, y, z + sa * r0, ca, sl, sa, c, a * Math.max(r0, .1), 0, mat, id, ex); this.vert(x + ca * r1, y + h, z + sa * r1, ca, sl, sa, c, a * Math.max(r0, .1), h, mat, id, ex); }
    for (let i = 0; i < seg; i++) { const k = s + i * 2; this.tri(k, k + 1, k + 3); this.tri(k, k + 3, k + 2); }
    if (r1 > .001 && !o.noTop) this.disc(x, y + h, z, r1, seg, ct, 1, { mat: o.topMat ?? mat, id: o.topId ?? id, x: ex }); if (o.bottom) this.disc(x, y, z, r0, seg, c, -1, { mat, id, x: ex }); return this;
  }
  disc(x, y, z, r, seg, col, up = 1, o = {}) { const c = lin(col), id = o.id ?? this.id(), s = this.v, mat = o.mat ?? 0; this.vert(x, y, z, 0, up, 0, c, 0, 0, mat, id, o.x ?? 0); for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; this.vert(x + Math.cos(a) * r, y, z + Math.sin(a) * r, 0, up, 0, c, Math.cos(a) * r, Math.sin(a) * r, mat, id, o.x ?? 0); } for (let i = 1; i <= seg; i++) up > 0 ? this.tri(s, s + i + 1, s + i) : this.tri(s, s + i, s + i + 1); return this; }
  ball(x, y, z, rx, ry, rz, seg, rings, col, o = {}) {
    const id = o.id ?? this.id(), mat = o.mat ?? 0, c = lin(col), s = this.v, v0 = o.from ?? 0, v1 = o.to ?? 1;
    for (let j = 0; j <= rings; j++) for (let i = 0; i <= seg; i++) { const b = (v0 + (v1 - v0) * j / rings) * Math.PI, a = i / seg * Math.PI * 2; const nx = Math.sin(b) * Math.cos(a), ny = Math.cos(b), nz = Math.sin(b) * Math.sin(a); const f = o.shape ? o.shape(nx, ny, nz) : 1; this.vert(x + nx * rx * f, y + ny * ry * f, z + nz * rz * f, nx / rx, ny / ry, nz / rz, c, a * rx, ny * ry, mat, id, o.x ?? 0); }
    const w = seg + 1; for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = s + j * w + i, b = a + 1, d = a + w, e = d + 1; this.tri(a, b, e); this.tri(a, e, d); } return this;
  }
  rod(a, b, r, col, o = {}) { // a thin bar between two points
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d); if (L < 1e-5) return this; const seg = o.seg || 5; const id = o.id ?? this.id(); const up = Math.abs(d[1] / L) > .95 ? [1, 0, 0] : [0, 1, 0]; _a.set(...d).normalize(); _b.set(...up).cross(_a).normalize(); const X = _b.clone(), Y = _a.clone().cross(X); const s = this.v, c = lin(col), r1 = o.r1 ?? r;
    for (let i = 0; i <= seg; i++) { const t = i / seg * Math.PI * 2, nx = X.x * Math.cos(t) + Y.x * Math.sin(t), ny = X.y * Math.cos(t) + Y.y * Math.sin(t), nz = X.z * Math.cos(t) + Y.z * Math.sin(t); this.vert(a[0] + nx * r, a[1] + ny * r, a[2] + nz * r, nx, ny, nz, c, t * r, 0, o.mat ?? 0, id, o.x ?? 0); this.vert(b[0] + nx * r1, b[1] + ny * r1, b[2] + nz * r1, nx, ny, nz, c, t * r, L, o.mat ?? 0, id, o.x ?? 0); }
    for (let i = 0; i < seg; i++) { const k = s + i * 2; this.tri(k, k + 2, k + 3); this.tri(k, k + 3, k + 1); } return this;
  }
  // flat shape in x/y pushed along z
  slab(pts, z0, z1, col, o = {}) {
    const id = o.id ?? this.id(), mat = o.mat ?? 0, c = lin(col), ce = lin(o.edge ?? col); const f = T.ShapeUtils.triangulateShape(pts.map(p => new T.Vector2(p[0], p[1])), []); const area = T.ShapeUtils.area(pts.map(p => new T.Vector2(p[0], p[1])));
    for (const [z, nz] of [[z1, 1], [z0, -1]]) { if (o.noBack && nz < 0) continue; const s = this.v; pts.forEach(p => this.vert(p[0], p[1], z, 0, 0, nz, c, p[0], p[1], mat, id, o.x ?? 0)); f.forEach(t => (nz > 0) ? this.tri(s + t[0], s + t[1], s + t[2]) : this.tri(s + t[0], s + t[2], s + t[1])); }
    const n = pts.length; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; const q = area > 0 ? [[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]] : [[b[0], b[1], z0], [a[0], a[1], z0], [a[0], a[1], z1], [b[0], b[1], z1]]; this.quad(q[0], q[1], q[2], q[3], ce, { mat: o.edgeMat ?? 0, id: o.edgeId ?? id, x: o.x ?? 0 }); } return this;
  }
  // a curved sheet: f(u,v) gives a point; rows lap over each other like shakes when lap > 0
  sheet(f, rows, segs, ulen, rowH, col, o = {}) {
    const c = lin(col), id = o.id ?? this.id(), mat = o.mat ?? MAT.SHAKE, lap = o.lap ?? .05;
    for (let r = 0; r < rows; r++) { const v0 = r / rows, v1 = (r + 1) / rows; for (let s = 0; s < segs; s++) { const u0 = s / segs, u1 = (s + 1) / segs; const a = f(u0, v0), b = f(u1, v0), d = f(u0, v1), e = f(u1, v1); _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); _b.set(d[0] - a[0], d[1] - a[1], d[2] - a[2]); if (_a.lengthSq() < 1e-6) _a.set(e[0] - d[0], e[1] - d[1], e[2] - d[2]); _a.cross(_b).normalize(); const n = [_a.x, _a.y, _a.z]; const L = lap; const A = [a[0] + n[0] * L, a[1] + n[1] * L, a[2] + n[2] * L], B = [b[0] + n[0] * L, b[1] + n[1] * L, b[2] + n[2] * L]; const uv = [[u0 * ulen, r * rowH + .004], [u1 * ulen, r * rowH + .004], [u1 * ulen, (r + 1) * rowH - .004], [u0 * ulen, (r + 1) * rowH - .004]]; this.quad(A, B, e, d, c, { mat, id, n, uv }); if (L) this.quad(a, b, B, A, mixc(c, '#1c1418', .45), { mat: 0, id, n }); } } return this;
  }
  geo(extra) {
    const g = new T.BufferGeometry(), v = this.v; const f = (a, n) => new T.BufferAttribute(a.slice(0, v * n), n);
    g.setAttribute('position', f(this.P, 3)); g.setAttribute('normal', f(this.N, 3)); g.setAttribute('aC', f(this.C, 3)); g.setAttribute('aU', f(this.U, 2)); g.setAttribute('aK', f(this.K, 4)); if (extra === 'bone') g.setAttribute('aBone', f(this.B, 1)); if (extra === 'sway') g.setAttribute('aSway', f(this.S, 1)); g.setIndex(new T.BufferAttribute(this.I.slice(0, this.ic), 1)); g.computeBoundingSphere(); return g;
  }
}
function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }


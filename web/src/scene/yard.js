// The yard, put together: one scene, one clock, one camera. It draws what `set` was last told and nothing else.
import * as T from 'three';
import { makeLook, morning } from './look.js';
import { lin } from './kit.js';
import { FIVE, LAMP_STATE, pace, people } from './people.js';
import { bloom, tuft, trees } from './plants.js';
import { SKY_F, SKY_V } from './sky.js';
import { BOX, HUTS, SLAB0, SLABS, WELL, buildYard, flowers, grass, height, lake, land, leaf, movers, paint, planting, room, spot, way } from './build.js';

const QUALITY = {
  high: { shadow: 4096, msaa: 4, ao: 1, paint: 4096, tufts: 17000, flowers: 1500, far: 520, trees: 74, land: 170, lod: 1, dpr: 1.75 },
  mid: { shadow: 2048, msaa: 4, ao: 1, paint: 2048, tufts: 9000, flowers: 900, far: 320, trees: 54, land: 130, lod: .8, dpr: 1.25 },
  low: { shadow: 2048, msaa: 0, ao: 0, paint: 2048, tufts: 3600, flowers: 420, far: 160, trees: 36, land: 90, lod: .55, dpr: 1 },
};
const mix = (a, b, f) => a + (b - a) * f, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ease = (t) => t * t * (3 - 2 * t);
const SMOKE_V = `uniform float uT; attribute vec4 aAt; varying vec2 q; varying float r; void main(){ q=uv; r=aAt.w; vec3 c=aAt.xyz; vec3 right=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0])); float h=uv.y; float w=mix(.35,1.9,h); vec3 p=c+right*(position.x*w+h*h*2.6+sin(uT*.5+h*4.+r*9.)*.28*h)+vec3(0.,h*8.5,0.); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;
const SMOKE_F = `precision highp float; layout(location=0) out vec4 oC; layout(location=1) out vec4 oN; uniform float uT; uniform vec3 uA,uB; in vec2 q; in float r;
float h2(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);} float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);} 
void main(){ float e=1.-abs(q.x*2.-1.); vec2 p=vec2(q.x*2.2+r*7.,q.y*5.-uT*.55); float n=vn(p)*.6+vn(p*2.1+3.)*.4; float a=smoothstep(.30,.52,n*.75+e*.5-q.y*.32)*smoothstep(0.,.06,q.y)*(1.-smoothstep(.45,1.,q.y)); oC=vec4(mix(uA,uB,smoothstep(.4,.7,n)),a*.62); oN=vec4(0.); }`;

/** Options for pictures made from the yard: `view` is a fixed camera, `only` the passers-by to keep, by number. */
export async function createYard(canvas, opt = {}) {
  const Q = QUALITY[opt.quality || 'high'], rest = () => new Promise((r) => setTimeout(r));
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!opt.keep });
  renderer.autoClear = false; renderer.outputColorSpace = T.LinearSRGBColorSpace; renderer.setPixelRatio(1);
  const look = makeLook(renderer, Q), { U, CU, mats, smats } = look, scene = new T.Scene(), cam = new T.PerspectiveCamera(34, 1.6, .12, 1300);
  const put = (geo, mat, smat) => { const m = new T.Mesh(geo, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; scene.add(m); if (smat) { const s = new T.Mesh(geo, smat); s.frustumCulled = false; s.matrixAutoUpdate = false; look.shadowScene.add(s); m.userData.shadow = s; } return m; };

  const map = new T.CanvasTexture(paint(Q.paint)); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8; map.minFilter = T.LinearMipmapLinearFilter; U.uPaint.value = map; U.uPaintBox.value.set(BOX.x, BOX.z, BOX.w, BOX.h); await rest();
  const state = new Float32Array(128 * 4), stTex = new T.DataTexture(state, 128, 1, T.RGBAFormat, T.FloatType); stTex.minFilter = stTex.magFilter = T.NearestFilter; U.uState.value = stTex; state[100 * 4 + 2] = 1; state[100 * 4 + 3] = 2;
  const bones = new Float32Array(192 * 2 * 4), boneTex = new T.DataTexture(bones, 192, 2, T.RGBAFormat, T.FloatType); boneTex.minFilter = boneTex.magFilter = T.NearestFilter; U.uBones.value = boneTex;
  const M = new T.Matrix4(), fix = (i, m) => { const e = m.elements; bones.set([e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]], i * 12); }, bone = (i, x, y, z, ry = 0, rz = 0, s = 1) => { M.compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(0, ry, rz, 'YXZ')), new T.Vector3(s, s, s)); const e = M.elements; bones.set([e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]], i * 12); boneTex.needsUpdate = true; };

  // sky
  const E = morning(), SU = { uZen: { value: E.zen }, uHor: { value: E.hor }, uHs: { value: E.hs }, uSun: U.uSun, uSunC: U.uSunC, uT: U.uT, uEve: U.uEve };
  put(new T.SphereGeometry(10, 48, 24), new T.ShaderMaterial({ glslVersion: T.GLSL3, uniforms: SU, vertexShader: SKY_V, fragmentShader: SKY_F, side: T.BackSide, depthWrite: false })).renderOrder = -10;
  U.uSun.value.copy(E.dir); U.uSunC.value.copy(E.sun).multiplyScalar(E.k); U.uSky.value.copy(E.sky).multiplyScalar(.92); U.uGnd.value.copy(E.gnd).multiplyScalar(.80); U.uFogC.value.copy(E.fog); U.uGlassSky.value.copy(E.zen).lerp(E.hor, .35); U.uEve.value = E.eve; CU.uFogSun.value.copy(E.fs); CU.uFogD.value = .0021; CU.uInk.value.set(.10, .07, .13); CU.uShadeC.value.set(.62, .66, .80);
  // things
  const yard = buildYard(); put(yard.k.geo(), mats.solid, smats.solid); put(yard.wires.geo(), mats.solid); await rest();
  put(land(Q.land), mats.land); put(lake(), mats.solid); await rest();
  const moving = put(movers(), mats.dyn, smats.dyn); const inside0 = [way(24), height(way(24), 24) + .02, 24.6], hut = put(room().translate(...inside0), mats.solid), door = put(leaf(), mats.dyn); hut.visible = door.visible = false;
  // the agents
  put(people(), mats.dyn, smats.dyn); const walk = pace({ height, spot, way, only: opt.only }); for (let i = 0; i < FIVE.length; i++) state[(LAMP_STATE + i) * 4 + 3] = 2; await rest();
  // plants
  const geos = trees(Q.lod); await rest(); const qt = new T.Quaternion(), up = new T.Vector3(0, 1, 0), pv = new T.Vector3(), sv = new T.Vector3();
  const batch = (geo, list, mat, smat) => {
    if (!list.length) return; const g = geo.clone(), tint = new Float32Array(list.length * 4), m = new T.InstancedMesh(g, mat, list.length);
    list.forEach((t, i) => { qt.setFromAxisAngle(up, t[3]); M.compose(pv.set(t[0], t[1] - .04, t[2]), qt, sv.setScalar(t[4])); m.setMatrixAt(i, M); const c = t[5] ? lin(t[5]) : [1, 1, 1], v = .9 + ((i * .37) % 1) * .2; tint.set([c[0] * v, c[1] * v, c[2] * v, (((i * .618 + t[0] * .13) % 1) + 1) % 1], i * 4); });
    g.setAttribute('iTint', new T.InstancedBufferAttribute(tint, 4)); m.frustumCulled = false; scene.add(m);
    if (smat) { const s = new T.InstancedMesh(g, smat, list.length); s.instanceMatrix = m.instanceMatrix; s.frustumCulled = false; look.shadowScene.add(s); }
  };
  for (const [sp, list] of Object.entries(planting(Q))) geos[sp].forEach((g, i) => batch(g, list.filter((_, j) => j % geos[sp].length === i), mats.leaf, sp === 'far' ? null : smats.leaf));
  batch(tuft(), grass(Q.tufts).map((t) => [t[0], t[1] + .04, t[2], t[3], t[4]]), mats.tuft);
  batch(bloom(), flowers(Q.flowers), mats.leaf);
  // smoke from the chimneys
  { const g = new T.PlaneGeometry(1, 1, 1, 12), n = HUTS, ig = new T.InstancedBufferGeometry(); ig.index = g.index; ig.setAttribute('position', g.attributes.position); ig.setAttribute('uv', g.attributes.uv); ig.instanceCount = n; ig.setAttribute('aAt', new T.InstancedBufferAttribute(new Float32Array(yard.smoke.flatMap((p, i) => [p.x, p.y, p.z, i / n])), 4)); const m = put(ig, new T.ShaderMaterial({ glslVersion: T.GLSL3, uniforms: { uT: U.uT, uA: { value: E.fog.clone().multiplyScalar(.9) }, uB: { value: E.fs.clone() } }, vertexShader: SMOKE_V.replace(/attribute/g, 'in').replace(/varying/g, 'out'), fragmentShader: SMOKE_F, transparent: true, depthWrite: false, side: T.DoubleSide })); m.renderOrder = 20; }

  const Y = { huts: Array.from({ length: HUTS }, (_, i) => ({ ...spot(i), tip: yard.tips[i] })), folk: [] };
  for (let i = 0; i < HUTS; i++) { const p = spot(i); U.uLit.value[i].set(p.x * .70, p.z * .70, 0, 6.2); } U.uLit.value[5].set(0, 0, 0, 1); U.uLit.value[6].set(0, 0, 0, 13);
  /** What the picture shows. light: 0..1 per hut, frozen: 0..1 per hut, wait: 0..1, lid: 0..1, coin: 0..1 along the way out or null. */
  const now = { light: Array(HUTS).fill(0), frozen: Array(HUTS).fill(0), wait: 0, lid: 0, coin: null };
  Y.set = (s) => {
    Object.assign(now, s);
    for (let i = 0; i < HUTS; i++) { const l = now.light[i]; state.set([ease(clamp(l * 2.2)), now.frozen[i], 1, l <= 0 ? -1 : clamp((l - .25) / .75) * 1.06], i * 4); U.uLit.value[i].z = ease(clamp(l * 2.2)); state[(LAMP_STATE + i) * 4 + 2] = ease(clamp(l * 2.2)) * (1 - now.frozen[i]); }
    for (let j = 0; j < SLABS; j++) state[(SLAB0 + j) * 4 + 1] = clamp(now.wait * SLABS - j);
    state[WELL * 4 + 1] = .12 + .9 * now.lid; state[WELL * 4 + 2] = 1; stTex.needsUpdate = true; U.uLit.value[6].z = 1.1 * now.lid;
    bone(0, 0, 1.5 + 2.25 * ease(now.lid), 0, now.lid * .5);
    if (now.coin === null) bone(1, 0, -9, 0); else coinAt(now.coin);
  };
  const coinAt = (f) => { // up out of the well, over the kerb, then rolling down the way to the viewer
    if (f < .22) { const q = f / .22; bone(1, 0, mix(.2, 2.45, ease(q)), 0, 0, 0); return; }
    const q = (f - .22) / .78, z = mix(0, 60, q * q * .55 + q * .45), x = z < 5 ? 0 : way(z), hop = clamp(1 - Math.abs(z - 2.6) / 2.8), y = z < 4.4 ? mix(2.45, 1.18, clamp((z - 1.2) / 3.2)) + hop * .5 : Math.max(height(x, z), .12) + .98; const tilt = clamp(q * 7);
    M.compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(0, 0, -Math.PI / 2 * tilt)).premultiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), z / .95)), new T.Vector3(1, 1, 1)); const e = M.elements; bones.set([e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]], 12); boneTex.needsUpdate = true;
  };

  // camera
  let w = 1, h = 1, asp = 1.6; const view = { p: [0, 0, 0], l: [0, 0, 0], fov: 34 }, c0 = new T.Vector3();
  const home = () => opt.view ?? (asp >= 1.05 ? { p: [mix(5, 1, clamp((asp - 1.2) / .6)), 13, 48], l: [mix(-1, -9.5, clamp((asp - 1.1) / .6)), 3.6, 0], fov: 38 } : { p: [2, 13, 45], l: [0, mix(.6, 0, clamp((asp - .45) / .4)), 0], fov: mix(56, 44, clamp((asp - .45) / .6)) });
  const START = { p: [way(24), 1.66, 27.4], l: [way(24) - .3, 1.72, 0], fov: 50 }, DOOR = [way(24), 0, 24.6];
  door.matrix.identity();
  const place = (v) => { cam.position.set(...v.p); cam.fov = v.fov; cam.updateProjectionMatrix(); cam.lookAt(...v.l); cam.updateMatrixWorld(true); };
  let mx = 0, my = 0, tx = 0, ty = 0; Y.lean = (x, y) => { tx = x; ty = y; };
  /** in: 0 inside behind the shut door, 1 the whole yard. */
  Y.camera = (t, inn, still) => {
    const H = home(); mx += (tx - mx) * .045; my += (ty - my) * .045; const sway = still ? 0 : 1, a = Math.sin(t * .11) * .055 * sway + mx * .07, b = Math.sin(t * .083 + 1) * .010 * sway - my * .02, R = Math.hypot(H.p[0], H.p[2]), a0 = Math.atan2(H.p[0], H.p[2]) + a; const far = { p: [Math.sin(a0) * R, H.p[1] * (1 + b), Math.cos(a0) * R], l: H.l, fov: H.fov };
    const inside = inn < .999; hut.visible = door.visible = inn < .46;
    if (inside) {
      const f = clamp((inn - .16) / .84), q = ease(f), out = [START.p[0] - .4, 1.4, 14], rise = [far.p[0] * .6 + START.p[0] * .4, 8, 24], u = 1 - q; const P = [START.p, out, rise, far.p];
      for (let i = 0; i < 3; i++) { view.p[i] = u * u * u * P[0][i] + 3 * u * u * q * P[1][i] + 3 * u * q * q * P[2][i] + q * q * q * P[3][i]; view.l[i] = mix(START.l[i], far.l[i], ease(clamp((q - .1) / .9))); } view.fov = mix(asp < 1 ? 64 : START.fov, far.fov, q);
      const op = ease(clamp(inn / .34)); M.compose(new T.Vector3(DOOR[0] - .92, height(DOOR[0], 24) + .02, DOOR[2] - .03), new T.Quaternion().setFromAxisAngle(up, op * 1.9), new T.Vector3(1, 1, 1)); const e = M.elements; bones.set([e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]], 24); boneTex.needsUpdate = true;
    } else Object.assign(view, far);
  };
  let dpr = 1; const cap = Q.dpr; Y.resize = (nw, nh, k = 1) => { w = nw; h = nh; asp = w / h; dpr = Math.min(devicePixelRatio || 1, cap) * k; renderer.setSize(Math.round(w * dpr), Math.round(h * dpr), false); look.resize(w, h, dpr); cam.aspect = asp; };
  Y.render = (t, still = false) => { U.uT.value = t; place(view); Y.folk = walk(t, { light: now.light, frozen: now.frozen, paid: now.lid > .5 }, fix, still); boneTex.needsUpdate = true; const near = view.p[1] < 12; look.fitShadow(c0.set(0, 0, near ? 4 : -4), near ? 34 : 46); look.drawShadow(); look.draw(scene, cam); };
  Y.warm = async () => { place(view); try { await Promise.all([renderer.compileAsync(scene, cam), renderer.compileAsync(look.shadowScene, look.shadowCam)]); } catch { /* compiles on the first picture instead */ } };
  Y.at = (x, y, z) => { const p = new T.Vector3(x, y, z).project(cam); return { x: (p.x * .5 + .5) * w, y: (.5 - p.y * .5) * h, ok: p.z < 1 }; };
  Y.stop = () => { renderer.dispose(); renderer.forceContextLoss(); };
  Y.set({}); void moving; return Y;
}

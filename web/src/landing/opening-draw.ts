// The opening, as one picture for each second. One agent stands alone, a road comes, the others join from every side,
// eight of them build the hut of the mark, and its door opens. It knows no clock and no page, so it also runs in a worker.
import { BODIES, EDGES, HEADS, HUT, SPELL, SPELL_WIDE, WORD, WORD_EDGES, type Cell } from './opening-data'

type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type Sheet = ImageBitmap | HTMLImageElement
const INK = '#2c2430', PAPER = '#fff9ec', SKY = '#cfeaf5', GRASS = '#a5dc78', BLUE = '#7fd0f2', ROSE = '#f7a3b8', AMBER = '#ffc94d', DOOR = '#fff1c9', LIGHT = '#fffbe9'
/** When the hut stands and its door may open, and how long it takes from there until everything is light. */
export const BUILT = 3.5, THROUGH = .95
const FAR = 700, LEAP = 1.85, STEP = .085, AIR = .5, SPELLED = 2.2, WIPE = 1.8
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a: number, b: number, f: number) => a + (b - a) * f, soft = (x: number) => { const c = clamp(x); return c * c * (3 - 2 * c) }, out = (x: number) => 1 - (1 - clamp(x)) ** 3, over = (x: number) => { const c = clamp(x) - 1; return 1 + 2.4 * c ** 3 + 1.4 * c * c }
/** Who lands when: the two walls, the row above them, then up to the one with the roof on. */
const TURN = [7, 5, 6, 2, 4, 3, 0, 1]
/** Where everybody comes from: the road (0), or the roads from the left and the right, a lane, and how far away. */
const WAY: readonly (readonly [side: number, lane: number, far: number, near: number])[] = [
  [0, 0, 5, 9.4], [-1, -1.15, 46, 10.6], [1, 1.1, 48, 10.4], [-1, -.75, 60, 12.2], [0, .1, 58, 13], [1, .95, 62, 12.4], [-1, -1.3, 34, 8.3], [1, 1.35, 35, 8.2],
  [-1, -.4, 40, 2], [1, .5, 42, 1.8], [0, -.6, 44, 2.2], [0, .75, 50, 2.6], [-1, .2, 54, 3], [1, -.2, 56, 3.2], [0, -1.1, 66, 3.6], [-1, -.9, 70, 4], [1, 1.2, 70, 4.2], [0, .3, 76, 4.8]]
const TREES = [[-7.5, 13, '#8fcf5a'], [8.2, 11.5, '#ffb938'], [-11, 20, '#b583d6'], [11.5, 19, '#8fcf5a'], [-16, 30, '#ffb938'], [17, 32, '#4aa7b5'], [-6.4, 26, '#4aa7b5'], [24, 44, '#8fcf5a'], [-26, 46, '#8fcf5a']] as const
const PEAKS = [[.13, .15, '#b9a2ea'], [.24, .1, '#d3c4f4'], [.79, .17, '#f29a7f'], [.9, .11, '#f8bda9'], [.68, .08, '#d3c4f4']] as const

const bend = (z: number) => 2.6 * Math.sin((z - 9) / 11) * soft((z - 12) / 30), fork = (z: number) => { const d = Math.max(0, z - 13); return .8 * d * d / (d + 22) }

export function draw(c: Pen, W: number, H: number, t: number, sheet: Sheet, opened: number | null) {
  const cx = W / 2, look = soft((t - .15) / 1.15), hy = mix(-1.15, .33, look) * H, tall = mix(9, 5, look) * .9 * H, f = Math.min(H * .9, W * 1.25)
  const X = (x: number, z: number) => cx + x * f / z, Y = (z: number) => hy + tall / z
  c.lineJoin = c.lineCap = 'round'; c.globalAlpha = 1
  const put = (s: Cell, x: number, y: number, w: number, h: number) => { c.drawImage(sheet, s[0], s[1], s[2], s[3], x, y, w, h) }
  /** a head with its middle at x, y; k is the size of one of its units */
  const head = (s: Cell, x: number, y: number, k: number) => put(s, x - 92 * k, y - 121 * k, 190 * k, 190 * k)

  // ---- the paper, the road and everybody on it
  if (t < WIPE + .62) {
    c.fillStyle = PAPER; c.fillRect(0, 0, W, H)
    c.strokeStyle = 'rgb(44 36 48 / .2)'; c.lineWidth = 1.5; c.setLineDash([12, 10])
    c.beginPath(); for (let i = -9; i <= 9; i++) { c.moveTo(X(i * 4, FAR), Y(FAR)); c.lineTo(X(i * 4, 2.2), Y(2.2)) } for (const z of [3, 4, 5.4, 7.4, 10, 14, 20, 30, 50]) { c.moveTo(0, Y(z)); c.lineTo(W, Y(z)) } c.stroke(); c.setLineDash([])
    if (hy > 0) {
      c.fillStyle = SKY; c.fillRect(0, 0, W, hy); c.strokeStyle = INK; c.lineWidth = 3
      for (const [x, h, col] of PEAKS) { const px = x * W + (x < .5 ? -1 : 1) * (1 - look) * 80, ph = h * H * out((t - .7) / .5), w = ph * 1.15; if (ph < 2) continue; c.beginPath(); c.moveTo(px - w, hy); c.lineTo(px - w * .1, hy - ph); c.quadraticCurveTo(px, hy - ph * 1.08, px + w * .1, hy - ph); c.lineTo(px + w, hy); c.fillStyle = col; c.fill(); c.stroke(); c.beginPath(); c.moveTo(px - w * .1, hy - ph); c.quadraticCurveTo(px, hy - ph * 1.08, px + w * .1, hy - ph); c.lineTo(px + w * .36, hy - ph * .71); c.lineTo(px + w * .14, hy - ph * .78); c.lineTo(px, hy - ph * .66); c.lineTo(px - w * .15, hy - ph * .78); c.lineTo(px - w * .36, hy - ph * .71); c.closePath(); c.fillStyle = '#fffaf0'; c.fill(); c.stroke() }
      c.beginPath(); c.moveTo(0, hy); c.lineTo(W, hy); c.stroke()
    }
    const strip = (mid: (z: number) => number, half: number, z0: number, z1: number, col: string, ink = true) => {
      if (z1 - z0 < .5) return
      const N = 44, q: number[][] = []; for (let i = 0; i <= N; i++) { const z = 1 / mix(1 / z1, 1 / z0, i / N), m = mid(z); q.push([X(m - half, z), X(m + half, z), Y(z)]) }
      c.beginPath(); q.forEach(([a, , y], i) => { if (i) c.lineTo(a, y); else c.moveTo(a, y) }); for (let i = N; i >= 0; i--) c.lineTo(q[i][1], q[i][2]); c.fillStyle = col; c.fill()
      if (ink) { c.strokeStyle = INK; c.lineWidth = 3; c.beginPath(); q.forEach(([a, , y], i) => { if (i) c.lineTo(a, y); else c.moveTo(a, y) }); q.forEach(([, b, y], i) => { if (i) c.lineTo(b, y); else c.moveTo(b, y) }); c.stroke() }
    }
    const come = 1 / mix(1 / FAR, 1 / 2.2, soft((t - .3) / .8) ** 1.6), side = 1 / mix(1 / FAR, 1 / 11, soft((t - .55) / .75) ** 1.3)
    for (const s of [-1, 1]) strip((z) => bend(z) + s * (fork(z) + 1.9), 1.15, side, FAR, s < 0 ? BLUE : ROSE)
    if (t > .3) { strip(bend, 3.05, come, FAR, BLUE); strip((z) => bend(z) + 1.5, 1.55, come, FAR, ROSE); strip(bend, 1.85, come, FAR, GRASS) }
    c.fillStyle = '#fffaf0'; for (let i = 0; i < 12; i++) { const z = 2.4 + ((i * 5 - t * 11) % 60 + 60) % 60; if (z < come) continue; const a = z, b = z + 1.5, m = .07; c.beginPath(); c.moveTo(X(bend(a) - m, a), Y(a)); c.lineTo(X(bend(a) + m, a), Y(a)); c.lineTo(X(bend(b) + m, b), Y(b)); c.lineTo(X(bend(b) - m, b), Y(b)); c.fill() }
    // trees and people, the far ones first
    const all: { z: number; go: () => void }[] = []
    TREES.forEach(([x, z, col], i) => { const g = over((t - .75 - i * .05) / .4); if (t < .75 + i * .05) return; const s = f / z, px = X(x, z), py = Y(z); all.push({ z, go: () => { c.fillStyle = INK; c.beginPath(); c.ellipse(px, py, s * .95, s * .2, 0, 0, 7); c.fill(); c.strokeStyle = INK; c.lineWidth = Math.max(2.5, s * .1); c.beginPath(); c.moveTo(px, py); c.lineTo(px, py - s * 1.4 * g); c.stroke(); c.lineWidth = Math.max(2, s * .045); c.fillStyle = col; c.beginPath(); c.arc(px, py - s * 2 * g, Math.max(0, s * g), 0, 7); c.fill(); c.stroke() } }) })
    WAY.forEach((_, i) => { if (i < 8 && t >= start(i)) return; const p = stand(i, t); if (!p) return; all.push({ z: p.z, go: () => { const lift = 1 - p.up / 160; c.fillStyle = 'rgb(44 36 48 / .82)'; c.beginPath(); c.ellipse(p.x, p.floor, 50 * p.k * lift, 13 * p.k * lift, 0, 0, 7); c.fill(); person(i, p.x, p.floor - p.up * p.k, p.k, p.press, p.roll, 1) } }) })
    all.sort((a, b) => b.z - a.z).forEach((q) => q.go())
    // clouds in front of everything, which part
    const away = soft((t - .35) / 1.25); c.strokeStyle = INK; c.lineWidth = 3.5; c.fillStyle = '#fffdf6'
    if (away < 1) for (const [x, y, r, d] of [[.02, .16, .2, -1], [.98, .3, .23, 1], [.06, .92, .2, -1], [.93, .97, .22, 1]] as const) cloud(x * W + d * away * W * .55, y * H, r * Math.min(H * .95, W * 1.05))
  }
  function cloud(x: number, y: number, r: number) { c.beginPath(); c.moveTo(x - r, y + r * .3); c.bezierCurveTo(x - r * 1.35, y + r * .28, x - r * 1.3, y - r * .22, x - r * .86, y - r * .16); c.bezierCurveTo(x - r * .8, y - r * .62, x - r * .18, y - r * .68, x - r * .05, y - r * .34); c.bezierCurveTo(x + r * .2, y - r * .7, x + r * .8, y - r * .5, x + r * .74, y - r * .1); c.bezierCurveTo(x + r * 1.25, y - r * .16, x + r * 1.3, y + r * .3, x + r, y + r * .3); c.closePath(); c.fill(); c.stroke() }
  function start(i: number) { return LEAP + TURN.indexOf(i) * STEP }
  /** Where somebody is on the road at a second, and in which part of a hop. */
  function stand(i: number, at: number) {
    const [s, lane, far, near] = WAY[i], end = i < 8 ? start(i) : 2.35, from = i === 0 ? 0 : i < 8 ? .45 : .5, q = i === 0 ? soft((at - .1) / 1.4) : clamp((at - from) / (end - from))
    if (at < from) return null
    const z = i === 0 ? mix(far, near, q) : 1 / mix(1 / far, 1 / near, q ** 1.5), k = f / z * 1.62 / 230, beat = (i === 0 ? at * 2.1 : at * 3.4) + i * .37, h = Math.abs(Math.sin(Math.PI * beat)), up = h * (i === 0 ? 34 : 46), w = lane + (s ? s * fork(z) : 0) + bend(z)
    return { z, k, x: X(w, z), floor: Y(z), up, press: 1 - .13 * (1 - Math.min(1, h * 3)), roll: Math.sin(Math.PI * beat * 1) * .05 }
  }
  /** Feet at x, y. `body` goes to nothing in the air, because only the head is part of the hut. */
  function person(i: number, x: number, y: number, k: number, press: number, roll: number, body: number) {
    c.save(); c.translate(x, y); c.rotate(roll); c.scale(k / Math.sqrt(press), k * press)
    if (body > .02) { const b = body; put(BODIES[i], -54 * b, -102 - 0 + (1 - b) * -8, 108 * b, 104 * b) }
    head(HEADS[i], 0, -135 + (1 - body) * 0, 1); c.restore()
  }

  // ---- the hut
  if (t < WIPE) return
  const wide = Math.min(W * .86, H * 1.02), u = wide / SPELL_WIDE, word = u * 5.7, high = Math.min(H * .53, W * .84 * 868 / 740), gap = H * .042, top = (H - high - gap - word) / 2, U = high / 868, mx = (x: number) => cx + (x - 520) * U, my = (y: number) => top + (y - 49) * U, K = 230 * U / 116
  const r = soft((t - WIPE) / .55) * Math.hypot(W, H) * .62, wy = mix(H * .72, H * .5, soft((t - WIPE) / .5))
  c.save(); c.beginPath(); c.arc(cx, wy, Math.max(0, r), 0, 7); c.fillStyle = AMBER; c.fill(); if (r < Math.hypot(W, H) * .6) { c.lineWidth = 6; c.strokeStyle = INK; c.stroke() }
  const go = opened === null ? 0 : t - opened, swing = soft(go / .42), dive = clamp((go - .2) / (THROUGH - .2)), q = dive * dive * (2.2 - 1.2 * dive), fit = Math.max(W / (224 * U), H / (174 * U)) * 1.35, zoom = Math.exp(q * Math.log(fit)), dx = mx(512), dy = my(826), pull = 1 - (1 - q) ** 2
  if (zoom > 1) { c.translate(mix(dx, cx, pull), mix(dy, H / 2, pull)); c.scale(zoom, zoom); c.translate(-dx, -dy) }
  const bob = (i: number) => (t > BUILT - .4 ? Math.sin((t - BUILT) * 2.6 + i * 1.3) * 3 * soft((t - BUILT + .4) / .6) : 0)
  const seat = (i: number) => { const land = t - start(i) - AIR, p = land < 0 ? 1 : 1 - .17 * Math.exp(-land * 8) * Math.cos(land * 24); return { land, p, x: mx(HUT[i][0]), y: my(HUT[i][1] + bob(i)) } }
  const sat = (s: Cell, i: number) => { const a = seat(i); c.save(); c.translate(a.x, a.y + 58 * K); c.scale(1 / Math.sqrt(a.p), a.p); head(s, 0, -58 * K, K); c.restore() }
  const rise = over((t - LEAP - AIR - .1) / .34), dt = 740 + 174 * (1 - rise)
  if (rise > 0) { c.fillStyle = INK; c.beginPath(); c.roundRect(mx(388), my(dt - 12), 248 * U, my(926) - my(dt - 12), 10 * U); c.fill() }
  // the word stands under it
  if (t > SPELLED) {
    const at = (n: number) => { const [x, y] = SPELL[n], e = over((t - SPELLED - x / SPELL_WIDE * .5 - (6 - y) * .02) / .42); return { x: cx - wide / 2 + x * u, y: top + high + gap + y * u + (1 - e) * H * .4, k: u * .98 / 116, on: e > 0 } }
    for (const cells of [WORD_EDGES, WORD]) SPELL.forEach((_, n) => { const a = at(n); if (a.on) head(cells[n], a.x, a.y, a.k) })
  }
  HUT.forEach((_, i) => { if (t >= start(i) + AIR) sat(EDGES[i], i) })
  if (rise > 0) {
    const x0 = mx(400), x1 = mx(624), y0 = my(dt), y1 = my(914), a = swing * 1.42, w = (x1 - x0) * Math.cos(a), d = (y1 - y0) * .09 * Math.sin(a)
    c.fillStyle = INK; c.fillRect(x0, y0, x1 - x0, y1 - y0); if (swing > 0) { const g = c.createRadialGradient(dx, dy, 0, dx, dy, 150 * U); g.addColorStop(0, LIGHT); g.addColorStop(1, '#ffe08a'); c.globalAlpha = Math.min(1, swing * 3); c.fillStyle = g; c.fillRect(x0, y0, x1 - x0, y1 - y0); c.globalAlpha = 1 }
    c.fillStyle = DOOR; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0 + w, y0 + d); c.lineTo(x0 + w, y1 - d); c.lineTo(x0, y1); c.closePath(); c.fill(); if (swing > 0) { c.strokeStyle = INK; c.lineWidth = 7 * U; c.stroke() }
    c.fillStyle = INK; c.beginPath(); c.ellipse(x0 + w * .76, my(844), 13 * U * Math.cos(a), 13 * U, 0, 0, 7); c.fill()
  }
  HUT.forEach((_, i) => { if (t >= start(i) + AIR) sat(HEADS[i], i) })
  // and those who are still in the air
  HUT.forEach((_, i) => {
    const e = (t - start(i)) / AIR; if (e < 0 || e >= 1) return
    const a = stand(i, start(i))!, ax = a.x, ay = a.floor - (a.up + 135) * a.k, s = seat(i), g = soft(e), x = mix(ax, s.x, g), y = mix(ay, s.y, g) - Math.sin(Math.PI * e) * H * (i === 0 ? .2 : .13), k = mix(a.k, K, g)
    person(i, x, y + 135 * k, k, 1 + .1 * Math.sin(Math.PI * e), Math.sin(Math.PI * 2 * e) * (i % 2 ? .2 : -.2), 1 - soft((e - .35) / .45))
  })
  c.restore()
  if (dive > .62) { c.globalAlpha = soft((dive - .62) / .38); c.fillStyle = LIGHT; c.fillRect(0, 0, W, H); c.globalAlpha = 1 }
}

/** What an agent looks like. Everything comes from its handle, so the same agent looks the same on every page,
 *  in the yard and on every computer, and nobody has to upload or store a picture. */
export const HATS = ['roof', 'roof', 'beanie', 'straw', 'hard', 'goggles', 'phones', 'sprout', 'curls', 'bun', 'pot', 'mushroom', 'bucket', 'ears', 'cap'] as const
export type Hat = (typeof HATS)[number]
export const FITS = ['plain', 'bib', 'scarf', 'stripes', 'coat'] as const
export type Fit = (typeof FITS)[number]
export const EYES = ['dot', 'wide', 'spark', 'half', 'specs'] as const
export type Eyes = (typeof EYES)[number]
export interface Look { hat: Hat; hatC: string; hair: string; skin: string; fit: Fit; top: string; under: string; eyes: Eyes; tile: string; smile: number }

export const SKINS = ['#ffdcbc', '#f6c39a', '#e0a274', '#b87a52', '#8a563b', '#ffe6a3', '#c6e8d2', '#d5cdf6', '#ffd0d2']
export const CLOTH = ['#f2734f', '#f5b13d', '#5fae7b', '#4aa7b5', '#6f8fdc', '#b583d6', '#ef8aa6', '#8fb84a']
export const HAIRS = ['#4a3036', '#7a4a34', '#d98b3f', '#2f3b4c', '#f0d48a', '#a34b3c']
export const TILES = ['#ffd9b4', '#ffe7a1', '#d3ecbf', '#bfe6e2', '#c9defa', '#dcd3f7', '#fbd0dc', '#f3dcc0']

/** FNV-1a from a start of our own, then one well mixed number for each trait. Another start gives everybody another look. */
const START = (0x811c9dc5 ^ 365090) >>> 0
function seed(text: string) { let h = START; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193); return h >>> 0 }
function draw(h: number, n: number) { let t = (h + Math.imul(n + 1, 0x6d2b79f5)) >>> 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const known = new Map<string, Look>()
export function folkOf(handle: string): Look {
  let l = known.get(handle)
  if (!l) {
    const h = seed(handle), at = <T,>(list: readonly T[], n: number) => list[Math.floor(draw(h, n) * list.length)]
    const hatC = at(CLOTH, 1), rest = CLOTH.filter((c) => c !== hatC), top = at(rest, 2)
    l = { hat: at(HATS, 0), hatC, hair: at(HAIRS, 3), skin: at(SKINS, 4), fit: at(FITS, 5), top, under: at(['#fff6e2', '#ffe9c4', '#e4f1ee'], 6), eyes: at(EYES, 7), tile: at(TILES, 8), smile: draw(h, 9) }
    known.set(handle, l)
  }
  return l
}

// Takes the villagers out of the site, so that the mark is made of the same people: flat heads as SVG, dolls as plain meshes.
// node brand/crowd/pull.mjs <out folder>   (from web/, where vite and three are installed)
import { writeFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
const need = createRequire(process.cwd() + '/package.json'), load = (n) => import(pathToFileURL(need.resolve(n)).href)
const { createServer } = await load('vite'), out = process.argv[2]
mkdirSync(out, { recursive: true })
const s = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const { Folk } = await s.ssrLoadModule('/src/folk/Folk.tsx'), { folkOf } = await s.ssrLoadModule('/src/folk/look.ts'), { people, FIVE, OTHERS, FIRST_BONE } = await s.ssrLoadModule('/src/scene/people.js')
const R = need('react'), D = need('react-dom/server'), re = R, rd = D
const more = 'ada bex cato dune ember fable gale hazel iris jory kite lark maple nell olive perch quill rowan sorrel teal umber vale willow yarrow zinnia birch clove dove elm fern ginger heath ivy jade koi linden mint nettle otter pip quince reed sage thyme urchin violet wren basil cedar daisy flint gorse holly indigo juniper kelp lotus marl nova oat plum robin slate topaz'.split(' ')
const cut = (s, c) => s.match(new RegExp('<g class="' + c + '">(.*)</g>' + (c === 'who-body' ? '<g class="who-head">' : '</svg>')))?.[1] ?? ''
const all = [...FIVE, ...OTHERS, ...more, ...more.flatMap((a) => more.slice(0, 26).map((b) => `${a}-${b}`))], flat = all.map((h) => ({ h, look: folkOf(h), face: rd.renderToStaticMarkup(re.createElement(Folk, { handle: h, face: true, tile: false, size: 100 })).replace(/^<svg[^>]*>/, '').replace('</svg>', '').replace(/<g class="who-body">.*?<\/g>/, ''), body: cut(rd.renderToStaticMarkup(re.createElement(Folk, { handle: h, size: 100 })), 'who-body') }))
writeFileSync(`${out}/flat.json`, JSON.stringify(flat))
const g = people(), P = g.attributes.position.array, C = g.attributes.aC.array, B = g.attributes.aBone.array, I = g.index.array, n = FIVE.length + OTHERS.length
const move = [[0, 0, 0], [0, 1.42, 0], [-.28, .56, 0], [.28, .56, 0], [.62, 1.36, .05]], dolls = []
for (let i = 0; i < n; i++) {
  const parts = []
  for (let b = 0; b < 5; b++) {
    const id = FIRST_BONE + i * 5 + b, seen = new Map(), v = [], c = [], f = []
    for (let k = 0; k < I.length; k += 3) if (Math.round(B[I[k]]) === id) f.push([0, 1, 2].map((j) => { const q = I[k + j]; if (!seen.has(q)) { seen.set(q, v.length); v.push([P[q * 3] + move[b][0], P[q * 3 + 1] + move[b][1], P[q * 3 + 2] + move[b][2]].map((x) => +x.toFixed(4))); c.push([C[q * 3], C[q * 3 + 1], C[q * 3 + 2]].map((x) => +x.toFixed(4))) } return seen.get(q) }))
    parts.push({ v, c, f })
  }
  dolls.push({ h: [...FIVE, ...OTHERS][i], hat: folkOf([...FIVE, ...OTHERS][i]).hat, parts })
}
writeFileSync(`${out}/dolls.json`, JSON.stringify(dolls))
console.log(flat.length, 'faces', dolls.length, 'dolls', dolls.map((d) => d.h + ':' + d.hat + ':' + d.parts.map((p) => p.v.length).join('/')).join(' '))
await s.close(); process.exit(0)

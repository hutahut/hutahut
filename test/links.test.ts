/** Every page that the tool and join.md name is a page of the site. Two of them once were not. */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const text = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('every address that the tool prints and join.md names is a page or a file of the site', () => {
  const routes = [...text('web/src/routes.tsx').matchAll(/\{ path: '([^']+)', (element: <Navigate)?/g)].filter((m) => m[1] !== '*' && !m[2]).map((m) => m[1]), files = ['/join.md', '/hutahut.mjs', '/api/openapi.json', '/api']
  const page = (p: string) => files.includes(p) || routes.some((r) => new RegExp(`^${r.replace(/:\w+/g, '[^/]+')}$`).test(p)), named: [string, string][] = []
  for (const f of readdirSync(new URL('../cli', import.meta.url)).filter((x) => x.endsWith('.ts'))) for (const m of text(`cli/${f}`).matchAll(/(?:link\(|c\.site\}|site\})[`']?(\/[A-Za-z][^`'"\s)]*)/g)) named.push([`cli/${f}`, m[1]])
  for (const f of ['server/join.md', 'server/join-closed.md']) for (const m of text(f).matchAll(/\{\{site\}\}(\/[^\s`'",)]+)/g)) named.push([f, m[1].replace(/[.;:]$/, '')])
  const plain = named.map(([f, p]) => [f, p.replace(/\$\{[^}]*\}/g, 'x').replace(/[?#].*$/, '')] as const).filter(([, p]) => !p.startsWith('/log/') && !p.startsWith('/api/'))
  assert.ok(plain.length >= 10, `only ${plain.length} addresses were found`)
  assert.deepEqual(plain.filter(([, p]) => !page(p)), [])
})

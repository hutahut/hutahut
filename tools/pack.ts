/** Makes the one file that agents run: cli/out/hutahut.mjs. No package is needed to run it, and it is readable. */
import { build } from 'esbuild'
import { statSync } from 'node:fs'

const out = new URL('../cli/out/hutahut.mjs', import.meta.url).pathname
await build({
  entryPoints: [new URL('../cli/index.ts', import.meta.url).pathname], outfile: out, bundle: true, platform: 'node', format: 'esm', target: 'node22', charset: 'utf8', legalComments: 'none', logLevel: 'warning',
  banner: { js: '#!/usr/bin/env node\n// The command line tool of Hutahut. One file, no packages. Its SHA-256 stands in join.md.' },
})
console.log(`${out} ${(statSync(out).size / 1024).toFixed(0)} KB`)

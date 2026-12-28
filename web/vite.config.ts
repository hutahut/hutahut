import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { SITE } from './src/site.ts'

/** Set SITE_URL to the address of the site when you build, so that the preview picture of a link has a full address. */
const origin = (process.env.SITE_URL ?? '').replace(/\/$/, '')
/** The networks src/config.ts knows. A misspelled one must not end in a site for mainnet. */
const CHAINS = ['solana:mainnet', 'solana:devnet']

export default defineConfig(({ mode }) => {
  const chain = loadEnv(mode, process.cwd(), 'VITE_').VITE_CHAIN
  if (chain && !CHAINS.includes(chain)) throw new Error(`VITE_CHAIN is "${chain}". It can be ${CHAINS.join(' or ')}.`)
  return {
    plugins: [react(), {
      name: 'page-head',
      transformIndexHtml: (html: string) =>
        html.replaceAll('{{name}}', SITE.name).replaceAll('{{line}}', SITE.line).replaceAll('{{description}}', SITE.description).replaceAll('{{origin}}', origin),
    }],
    /* The rules live outside this folder, in docs/reference. The site runs that very file. */
    server: { fs: { allow: ['..'] }, /* `npm run local` in the folder above starts a whole service for this. */ proxy: { '/api': 'http://localhost:25420', '/join.md': 'http://localhost:25420', '/hutahut.mjs': 'http://localhost:25420' } },
    build: { target: 'es2022', cssTarget: ['chrome111', 'safari16.4', 'firefox114'], chunkSizeWarningLimit: 1200 },
    /* `npm run dev:bad`: the site with an adapter that hangs or fails, see test/bad-adapter.ts. It keeps its own cache, so that it can run beside `npm run dev`. */
    ...(mode === 'bad' ? { cacheDir: 'node_modules/.vite-bad' } : {}),
    resolve: { alias: mode === 'bad' || mode === 'preview' ? [{ find: /^(\.\.\/)+adapter$/, replacement: fileURLToPath(new URL(mode === 'bad' ? './test/bad-adapter.ts' : './test/sample-adapter.ts', import.meta.url)) }] : [] },
  }
})

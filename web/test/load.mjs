// Loads a module of the site in Node, the way Vite would.
import { createServer } from 'vite'
export async function load(...paths) {
  const server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), logLevel: 'error', appType: 'custom', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false, watch: null, fs: { strict: false } } })
  try { const out = []; for (const p of paths) out.push(await server.ssrLoadModule(p)); return out } finally { await server.close() }
}

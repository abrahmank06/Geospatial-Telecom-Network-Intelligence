import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const version = '2025Q1-v1'
const folder = fileURLToPath(new URL('../dashboard_export/' + version + '/', import.meta.url))
const manifest = readFileSync(resolve(folder, 'manifest.json'))
const release = JSON.parse(manifest.toString())
const files = new Map<string, string>()
for (const asset of Object.values(release.assets) as { path: string; sha256: string }[]) {
  if (!/^(footprints\/)?[\w-]+\.(geo)?json$/.test(asset.path)) throw Error('Unsafe snapshot path')
  files.set(asset.path, asset.sha256)
}

function asset(path: string) {
  if (path === 'manifest.json') return manifest
  const data = readFileSync(resolve(folder, path))
  if (createHash('sha256').update(data).digest('hex') !== files.get(path)) throw Error('Snapshot mismatch: ' + path)
  return data
}

// A small display grid keeps the full tile table off the opening page.
function openingMap() {
  const entry=release.assets.children
  const tiles=JSON.parse(asset(entry.path).toString())
  const keys=new Set<string>()
  const cells=new Map<number,number>()
  let tests=0
  for(const t of tiles){
    if(!/^[0-3]{16}$/.test(t.source_quadkey)||keys.has(t.source_quadkey)||!Number.isSafeInteger(t.tests)
      ||t.tests<0||![t.centroid_lon,t.centroid_lat].every(Number.isFinite))throw Error('Invalid opening map data')
    keys.add(t.source_quadkey)
    tests+=t.tests
    const cell=Math.floor((t.centroid_lon-60)*10)*1000+Math.floor((38-t.centroid_lat)*10)
    cells.set(cell,(cells.get(cell)??0)+1)
  }
  if(keys.size!==entry.count)throw Error('Incomplete opening map')
  return {tests,cells:[...cells]}
}

export default defineConfig({
  base: 'base: '/Geospatial-Telecom-Network-Intelligence/',',
  publicDir: false,
  define: { __SNAPSHOT__: JSON.stringify(version), __OPENING_MAP__: JSON.stringify(openingMap()) },
  plugins: [react(), tailwind(), {
    name: 'pakconnect-snapshot',
    configureServer(server) {
      server.middlewares.use('/data/' + version, (req, res, next) => {
        const path = req.url?.split('?')[0].slice(1) ?? ''
        if (!files.has(path) && path !== 'manifest.json') return next()
        res.setHeader('Content-Type', 'application/json')
        res.end(asset(path))
      })
    },
    generateBundle() {
      for (const path of ['manifest.json', ...files.keys()]) {
        this.emitFile({ type: 'asset', fileName: 'data/' + version + '/' + path, source: asset(path) })
      }
    },
  }],
  build: { reportCompressedSize: false },
})

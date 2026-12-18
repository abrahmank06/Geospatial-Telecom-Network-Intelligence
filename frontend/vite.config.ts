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

export default defineConfig({
  base: './',
  publicDir: false,
  define: { __SNAPSHOT__: JSON.stringify(version) },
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

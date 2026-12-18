import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { createServer, preview } from 'vite'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(20000)
page.setDefaultNavigationTimeout(45000)
page.on('console', message => { if (message.type() === 'error') console.error(message.text()) })
const errors = []
const requests = []
page.on('pageerror', error => errors.push(error.message))
page.on('request', request => {
  if (request.url().includes('/data/2025Q1-v1/')) requests.push(request.url().split('/').pop())
})
const data = JSON.parse(await readFile('../dashboard_export/2025Q1-v1/overview.json', 'utf8'))
const row = data.find(item => item.id === 'PAK')
async function verify() {
  await page.waitForSelector('dd')
  assert.deepEqual(await page.locator('dd').allTextContents(), [
    row.eligible.toLocaleString('en-US'), (100 * row.lower / row.eligible).toFixed(1) + '%', String(row.primary_count),
  ])
  assert.deepEqual(requests.splice(0), ['manifest.json', 'overview.json'])
}
async function layout(width, height, file) {
  await page.setViewportSize({ width, height })
  await page.evaluate(() => document.fonts.ready)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (file) await page.screenshot({ path: 'screenshots/' + file + '.png', fullPage: true })
}
let server
try {
  await mkdir('screenshots', { recursive: true })
  server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
  await server.listen()
  await page.goto(server.resolvedUrls.local[0])
  await verify()
  console.log('Development server and KPIs passed')
  await page.evaluate(async () => {
    const api = await import('/src/data.ts')
    const index = await fetch('/data/2025Q1-v1/chunk_index.json').then(r => r.json())
    const [a, b] = await Promise.all([api.districtFootprints(index[0].district_id), api.districtFootprints(index[0].district_id)])
    if (a !== b || a.features.length !== index[0].count) throw Error('Chunk load failed')
  })
  assert.equal(requests.filter(name => name.endsWith('.geojson')).length, 1)
  requests.length = 0
  await page.goto('about:blank')
  await server.close()
  server = await preview({ base: '/pakconnect/', preview: { host: '127.0.0.1', port: 0 } })
  const url = server.resolvedUrls.local[0]
  assert(url.endsWith('/pakconnect/'))
  await page.goto(url)
  await verify()
  await layout(1440, 900, 'desktop')
  await page.getByLabel('Collapse sidebar').click()
  await page.getByLabel('Expand sidebar').click()
  const links = await page.locator('nav:visible a').allTextContents()
  assert.equal(links.length, 6)
  for (const title of [...links.slice(1), links[0]]) {
    await page.getByRole('link', { name: title, exact: true }).click()
    await page.getByRole('heading', { name: title, exact: true }).waitFor()
    if (title === 'Overview') await verify()
    else assert.equal(requests.length, 0)
    await page.reload()
    await page.getByRole('heading', { name: title, exact: true }).waitFor()
    if (title === 'Overview') await verify()
    else assert.equal(requests.length, 0)
  }
  await layout(768, 1024)
  await layout(320, 700)
  await layout(390, 844, 'mobile')
  const toggle = page.getByLabel('Open navigation')
  await toggle.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  assert(await toggle.evaluate(node => node === document.activeElement))
  await toggle.click()
  await page.getByRole('link', { name: 'Hotspots' }).click()
  await page.getByRole('heading', { name: 'Hotspots' }).waitFor()
  await page.route('**/overview.json', route => route.fulfill({ json: data.map(item =>
    item.id === 'PAK' ? { ...item, eligible: null } : item) }), { times: 1 })
  await page.goto('about:blank')
  await page.goto(url + '#/')
  await page.getByRole('alert').waitFor()
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.waitForSelector('dd')
  assert.equal(await page.locator('dd').first().textContent(), '14,662')
  assert.deepEqual(errors, [])
  console.log('Chrome', browser.version(), 'production routes, refresh, layouts, keyboard, cache and retry passed')
} finally {
  await browser.close()
  await server?.close()
}

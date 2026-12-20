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
async function verify(cached=false) {
  await page.waitForSelector('dd')
  assert.equal(await page.getByText('Key insights').count(),0)
  assert.equal(await page.locator('.regional-bars button').count(),8)
  assert.deepEqual(await page.locator('.regional-bars [aria-pressed=true] strong').allTextContents(),['44.7%','55.3%'])
  assert.deepEqual(await page.locator('dd').allTextContents(), [
    row.eligible.toLocaleString('en-US'), (100 * row.lower / row.eligible).toFixed(1) + '%', String(row.primary_count), String(row.adverse),
  ])
  await page.getByLabel('Zoom in', { exact: true }).waitFor()
  assert.deepEqual(requests.splice(0).sort(), cached ? [] : ['centroids.json', 'manifest.json', 'overview.json', 'regions.geojson'])
}
async function layout(width, height, file) {
  await page.setViewportSize({ width, height })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => {
    const canvas = document.querySelector('.maplibregl-canvas')
    return canvas?.clientWidth >= 250 && canvas.clientHeight >= 300
      && canvas.clientWidth === document.querySelector('.map-space').clientWidth
  })
  await page.waitForSelector('.map-canvas[data-full-extent="true"]')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (file) await page.screenshot({ path: 'screenshots/' + file + '.png', fullPage: true })
}
async function methodologyChecks() {
  const root=page.locator('.method-page')
  await root.waitFor()
  assert.deepEqual(requests.splice(0).sort(),['manifest.json','methodology.json','overview.json','regions.geojson'])
  const shares=async()=>root.locator('.method-ring strong').allTextContents()
  assert.deepEqual(await shares(),['36.87%','1.22%'])
  await root.getByText('All measured locations',{exact:true}).click()
  assert.deepEqual(await shares(),['40.86%','1.78%'])
  await root.getByText('Analysed locations',{exact:true}).click()
  await root.locator('.method-map button').first().click()
  assert.equal(await root.locator('.method-map button[aria-pressed=true]').count(),1)
  await root.locator('.method-map button').first().click()
  await root.getByText('Check confidence',{exact:true}).click()
  assert.match(await root.locator('.step-caption').innerText(),/13,540/)
  await root.getByText('Compare original and grouped tiles').click()
  await root.locator('.tile-example').waitFor()
  assert.equal(await root.locator('.tile-map span').count(),32)
  assert.deepEqual(requests.splice(0),['children.json'])
  await root.getByText('Trace primary hotspots').click()
  await root.getByText('7 investment candidates',{exact:true}).waitFor()
  for(const width of [1440,768,320]){
    await page.setViewportSize({width,height:900})
    await page.evaluate(()=>document.fonts.ready)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.evaluate(()=>window.scrollTo(0,0))
    if(width!==768)await page.screenshot({path:'screenshots/methodology'+(width===320?'-mobile':'')+'.png',fullPage:true})
  }
  await root.getByText('Trace individual locations').click()
  await root.getByText('187 investment candidates',{exact:true}).waitFor()
  await root.getByText('Model details').first().click()
  assert.match(await root.locator('details[open]').innerText(),/0.290/)
  await page.setViewportSize({width:1440,height:900})
  requests.length=0
}
async function checkChart(file) {
  const chart = page.locator('.national-chart')
  const picker = chart.getByRole('combobox')
  const check = async (values, total) => {
    await chart.locator('.donut svg').waitFor()
    assert.equal(await chart.locator('.donut strong').innerText(), total.toLocaleString('en-US'))
    const slices = await chart.locator('.donut circle').evaluateAll(circles=>circles.map(c=>[
      parseFloat(c.getAttribute('stroke-dasharray')), Number(c.getAttribute('stroke-dashoffset'))]))
    let offset = 0
    for (const n of Object.values(values).filter(Boolean)) {
      const [length,start] = slices.shift()
      assert(Math.abs(length - 100*n/total)<1e-6 && Math.abs(start+offset)<1e-6)
      offset += length
    }
    assert.equal(slices.length,0)
    assert.deepEqual(await chart.locator('li').allTextContents(), Object.entries(values).map(([key, count]) =>
      key + count.toLocaleString('en-US') + (100 * count / total).toFixed(1) + '%'))
    assert(await chart.evaluate(node=>node.scrollWidth<=node.clientWidth))
  }
  const { Low, Moderate, Higher } = row.reliability
  await check({ 'Very low': row.reliability['Very low'], Low, Moderate, Higher }, row.parents)
  await chart.screenshot({ path: 'screenshots/' + file + '.png' })
  await picker.focus()
  await page.keyboard.press('ArrowDown')
  await check({ Lower: row.lower, Higher: row.higher }, row.eligible)
  await chart.screenshot({ path: 'screenshots/' + file + '-profile.png' })
  await picker.selectOption('reliability')
  await page.evaluate(() => window.scrollTo(0, 0))
  console.log(file, 'counts, percentages and keyboard selection passed')
}
async function checkMap() {
  const totals = async (layer = 'analysed') => page.evaluate(layer => {
    const map = window.testMap
    const features = map.queryRenderedFeatures({ layers: [layer] })
    return features.reduce((sum, { properties: p }) => [
      sum[0] + (p.point_count ?? 1), sum[1] + (p.low ?? p.lower),
    ], [0, 0])
  }, layer)
  const settled = () => page.evaluate(() => new Promise(resolve => {
    window.testMap.once('idle', () => resolve(true))
    window.testMap.triggerRepaint()
  }))
  assert.deepEqual(await totals(), [row.eligible, row.lower])
  const grey = page.getByLabel('Insufficient measurements', { exact: true })
  await grey.check()
  await page.waitForFunction(() => window.testMap.getLayer('insufficient') && window.testMap.loaded())
  await settled()
  assert.deepEqual(await totals(), [row.eligible, row.lower])
  assert.deepEqual(await totals('insufficient'), [row.parents - row.eligible, 0])
  await grey.uncheck()
  const higher = page.getByLabel('Higher performance', { exact: true })
  await higher.uncheck()
  await page.waitForFunction(() => window.testMap.queryRenderedFeatures({ layers: ['analysed'] })
    .every(({ properties: p }) => (p.low ?? p.lower) === (p.point_count ?? 1)))
  await settled()
  assert.deepEqual(await totals(), [row.lower, row.lower])
  await higher.check()
  await page.waitForFunction(() => window.testMap.queryRenderedFeatures({ layers: ['analysed'] })
    .some(({ properties: p }) => p.low < p.point_count))
  await settled()
  const marker = async () => page.evaluate(() => {
    const map = window.testMap
    const features = map.queryRenderedFeatures({ layers: ['analysed'] })
    const feature = features.sort((a,b) => (b.properties.point_count ?? 1) - (a.properties.point_count ?? 1))[0]
    const point = map.project(feature.geometry.coordinates)
    const rect = map.getCanvas().getBoundingClientRect()
    return [rect.left + point.x, rect.top + point.y]
  })
  const group = await marker()
  await page.mouse.move(...group)
  await page.getByText('Select to zoom in').waitFor()
  const before = await page.evaluate(() => window.testMap.getZoom())
  await page.mouse.click(...group)
  await page.waitForFunction(z => window.testMap.getZoom() > z && !window.testMap.isMoving(), before)
  const locations = JSON.parse(await readFile('../dashboard_export/2025Q1-v1/centroids.json', 'utf8'))
  for (const district of ['Karachi', 'Lahore', 'Islamabad', 'Barkhan']) {
    const ids = data.filter(r => r.scope === 'district' && r.name.includes(district)).map(r => r.id)
    const location = locations.rows.find(r => ids.includes(r[3]) && r[5])
    assert(location, district)
    await page.evaluate(center => window.testMap.jumpTo({ center, zoom: 11 }).getZoom(), location.slice(1, 3))
    await settled()
    assert(await page.evaluate(() => {
      const points = window.testMap.queryRenderedFeatures({ layers: ['analysed'] })
      return points.length > 0 && points.every(f => !f.properties.cluster)
    }), district)
    if (district === 'Lahore') {
      await page.locator('.map-space').screenshot({ path: 'screenshots/lahore.png' })
    }
  }
  await page.mouse.move(...await marker())
  await page.locator('.performance-tip').getByText(/Measurement confidence/).waitFor()
  await page.mouse.click(...await marker())
  const panel = page.locator('.location-panel')
  await panel.getByText('Reasons to take a closer look').waitFor()
  await page.locator('.map-inspection').screenshot({ path: 'screenshots/inspection.png' })
  await panel.getByText('Show measured footprint').click()
  await page.getByText(/Select a measured tile/).waitFor()
  await settled()
  assert.deepEqual(await totals(), [0, 0])
  await panel.getByText('Technical details').click()
  const key = (await panel.innerText()).match(/Quadkey (\d+)/)[1]
  assert(await page.evaluate(key => window.testMap.queryRenderedFeatures({layers:['chosen']})
    .some(f => f.properties.key === key), key))
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.map-space').scrollIntoViewIfNeeded()
  await settled()
  const tile = await page.evaluate(key => {
    const map = window.testMap
    const f = map.queryRenderedFeatures({layers:['measured']}).find(f => f.properties.key === key)
    const ring = f.geometry.coordinates[0]
    const points = ring.map(p => map.project(p))
    return { x: points.reduce((s,p) => s+p.x,0)/points.length, y: points.reduce((s,p) => s+p.y,0)/points.length }
  }, key)
  await page.locator('.maplibregl-canvas').click({ position: tile })
  await panel.getByText('Reasons to take a closer look').waitFor()
  await settled()
  assert(await panel.evaluate(node => {
    const map = document.querySelector('.map-space').getBoundingClientRect()
    return map.top >= -2 && map.bottom <= node.getBoundingClientRect().top
  }))
  await page.screenshot({ path: 'screenshots/footprint-mobile.png' })
  await panel.getByText('Technical details').click()
  assert((await panel.innerText()).includes('Quadkey ' + key))
  assert(await panel.evaluate(node => node.scrollWidth <= node.clientWidth))
  await page.getByLabel('Close location details').click()
  await page.setViewportSize({ width: 1440, height: 900 })
  console.log('Marker, measured footprint and mobile panel agree', key)
  const greyLocation = locations.rows.find(r => !r[5])
  await page.evaluate(center => window.testMap.jumpTo({ center, zoom: 11 }).getZoom(), greyLocation.slice(1, 3))
  await grey.check()
  await higher.uncheck()
  await page.getByLabel('Lower performance', { exact: true }).uncheck()
  await settled()
  await page.locator('.maplibregl-canvas').click()
  await panel.getByText(/Too few measurements/).waitFor()
  assert.equal(await panel.getByText('Reasons to take a closer look').count(), 0)
  await grey.uncheck()
  await panel.waitFor({ state: 'hidden' })
  console.log('Insufficient measurements and filtered selection passed')
  const picker = page.getByLabel('Geography')
  const regions = data.filter(r => r.scope === 'region')
  await page.locator('.comparison thead button').nth(1).click()
  assert.equal(await page.locator('.comparison tbody button').first().innerText(), 'Punjab')
  await page.getByRole('button', {name:/^Explore Punjab,/}).click()
  for (const region of regions) {
    if (region.name !== 'Punjab') await picker.selectOption(region.id)
    await page.getByLabel('Zoom in', { exact: true }).waitFor()
    await settled()
    assert.equal(await picker.inputValue(), region.id)
    const selected=page.locator('.regional-bars [aria-pressed=true]')
    assert((await selected.innerText()).includes(region.name))
    assert.deepEqual(await selected.locator('strong').allTextContents(),[region.lower,region.higher].map(n=>(100*n/region.eligible).toFixed(1)+'%'))
    assert.deepEqual(await totals(), [region.eligible, region.lower], region.name)
    const expected = [region.eligible.toLocaleString('en-US'), (100 * region.lower / region.eligible).toFixed(1) + '%',
      String(region.primary_count), String(region.adverse)]
    assert.deepEqual(await page.locator('.stats dd').allTextContents(), expected)
    assert.equal(await page.locator('.coverage progress').count(), 2)
    assert((await page.locator('.distribution').innerText()).includes(region.name))
    await page.evaluate(() => window.testMap.panBy([30, 20], { duration: 0 }).getZoom())
    await settled()
    assert.deepEqual(await page.locator('.stats dd').allTextContents(), expected)
  }
  await page.getByLabel('Reset to Pakistan').click()
  await page.getByLabel('Zoom in', { exact: true }).waitFor()
  await settled()
  assert.equal(await picker.inputValue(), 'PAK')
  assert.equal(await page.locator('.coverage progress').count(), 4)
  assert.deepEqual(await totals(), [row.eligible, row.lower])
  console.log('All seven regional maps, KPIs, coverage, comparison, panning and national reset passed')
  console.log('National totals, visibility, expansion and individual markers passed')
}
async function explorerChecks() {
  const source = JSON.parse(await readFile('../dashboard_export/2025Q1-v1/centroids.json', 'utf8')).rows
  const expected = rows => [...[7,8,9].map(i => {
    const a = rows.map(r => r[i]).sort((a,b)=>a-b)
    return a.length ? ((a[Math.floor(a.length/2)] + a[Math.floor((a.length-1)/2)])/2).toFixed(2) : 'Unavailable'
  }), rows.length.toLocaleString('en-US')]
  const check = async rows => assert.deepEqual(await page.locator('.explorer dd').allTextContents(), expected(rows))
  const layer = name => page.locator('.layer-switch').getByRole('button',{name,exact:true}).click()
  const ready = () => page.getByLabel('Fit selected geography').waitFor()
  const eligible = source.filter(r=>r[5])
  await ready()
  await check(eligible)
  const bands = await page.locator('.metric-bands').innerText()
  const expectedBands = i => {
    const values = eligible.map(r=>r[i]).sort((a,b)=>a-b)
    return [1,2,3,4].map(n=>{
      const pos = (values.length-1)*n/5
      return (values[Math.floor(pos)]*(1-pos%1)+values[Math.ceil(pos)]*(pos%1)).toFixed(2)
    })
  }
  for (const label of expectedBands(7)) assert(bands.includes(label))
  const zoom = await page.evaluate(()=>Math.floor(window.testMap.getZoom()))
  const groups = await page.evaluate(()=>window.testMap.queryRenderedFeatures({layers:['analysed']}).map(f=>f.properties))
  assert.equal(groups.reduce((sum,p)=>sum+(p.point_count??1),0),eligible.length)
  const largest = groups.sort((a,b)=>(b.point_count??1)-(a.point_count??1))[0]
  const cell = 512*2**zoom/48
  const members = eligible.filter(r=>[Math.floor((r[1]+180)/360*cell),
    Math.floor((1-Math.asinh(Math.tan(r[2]*Math.PI/180))/Math.PI)/2*cell)].join(',')===largest.cluster_id)
  assert.equal(members.length,largest.point_count)
  assert.deepEqual(['down','up','latency'].map(k=>largest[k+'Value'].toFixed(2)),expected(members).slice(0,3))
  assert.deepEqual(await page.locator('.layer-switch button').allTextContents(), ['Download','Upload','Latency','Profile'])
  const tabs=page.getByRole('group',{name:'Distribution metric'})
  assert.deepEqual(await tabs.locator('button').allTextContents(),['Download','Upload','Latency'])
  await layer('Profile')
  for(const [i,name] of [[1,'Upload'],[2,'Latency'],[0,'Download']]) {
    await tabs.getByRole('button',{name}).click()
    assert.equal(await page.locator('.histogram strong').innerText(),expected(eligible)[i]+(i===2?' ms':' Mbps'))
    assert.equal(await page.locator('.layer-switch [aria-pressed=true]').innerText(),name)
  }
  for (const name of ['Upload','Latency','Profile','Download']) {
    await layer(name)
    if (name==='Upload'||name==='Latency') {
      assert.equal(await tabs.locator('[aria-pressed=true]').innerText(),name)
      const text = await page.locator('.metric-bands').innerText()
      for (const label of expectedBands(name==='Upload'?8:9)) assert(text.includes(label))
    }
    await page.waitForFunction(name=>window.testMap.getPaintProperty('analysed','circle-color')[1]===name,
      ({Upload:'up',Download:'down'})[name]??name.toLowerCase())
  }
  const filters = page.locator('.explorer-filters select')
  for (const [i,levels] of [[0,null],[2,['Moderate','Higher']],[3,['Higher']]]) {
    await filters.nth(2).selectOption(String(i))
    await ready()
    await check(source.filter(r=>!levels||levels.includes(r[10])))
    assert.equal(await page.locator('.metric-bands').innerText(),bands)
  }
  const empty = data.find(d=>d.scope==='district'&&!d.reliability.Higher)
  assert(empty)
  await filters.nth(1).selectOption(empty.id)
  await page.getByText(/No matching locations/).waitFor()
  await check([])
  assert.equal(await page.locator('.range-chart').count(),0)
  await page.getByText('Reset filters').click()
  await ready()
  const punjab = data.find(r=>r.name==='Punjab')
  await filters.first().selectOption(punjab.id)
  await ready()
  await check(eligible.filter(r=>r[4]===punjab.id))
  const lahore = data.find(r=>r.name==='Lahore')
  await page.locator('.district-scroll').getByRole('button',{name:'Lahore',exact:true}).click()
  await ready()
  const local = eligible.filter(r=>r[3]===lahore.id)
  await check(local)
  const comparison = await page.locator('.range-item').allInnerTexts()
  assert.equal(comparison.length,3)
  comparison.forEach((text,i)=>assert(text.includes(expected(local)[i])&&text.includes('Pakistan median · '+expected(eligible)[i])))
  assert.equal(await page.locator('.metric-bands').innerText(),bands)
  const counts = await page.locator('.histogram li').allTextContents()
  assert.equal(counts.reduce((n,s)=>n+Number(s.split(' · ')[1].split(' ')[0].replaceAll(',','')),0),local.length)
  await page.evaluate(center=>window.testMap.jumpTo({center,zoom:13}).getZoom(),local[0].slice(1,3))
  await page.getByText(/Select a measured tile/).waitFor()
  await layer('Latency')
  await page.waitForFunction(()=>window.testMap.getPaintProperty('measured','fill-color')[1]==='latency' &&
    window.testMap.queryRenderedFeatures({layers:['measured']}).length)
  assert.equal(await page.evaluate(()=>window.testMap.getZoom()),13)
  await page.evaluate(center=>window.testMap.jumpTo({center,zoom:11}).getZoom(),local[0].slice(1,3))
  await page.waitForFunction(()=>window.testMap.loaded() && window.testMap.queryRenderedFeatures({layers:['analysed']}).length)
  await page.locator('.maplibregl-canvas').click()
  await page.locator('.location-panel').getByText('Technical details').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.location-panel').waitFor({state:'hidden'})
  await page.locator('.individual summary').click()
  await page.locator('.pager button').last().click()
  assert.equal(await page.locator('.individual tbody th').first().innerText(),local[20][0])
  console.log('Explorer medians, map groups, four layers, thresholds, district, empty state, histogram and paging passed')
}
async function hotspotChecks() {
  await page.getByLabel('Zoom in',{exact:true}).waitFor()
  assert.deepEqual(requests.splice(0).sort(),['manifest.json','primary.json','regions.geojson'])
  const stats = page.locator('.hotspots dd')
  assert.deepEqual(await stats.allTextContents(),['213','12,006','29,366,114','128'])
  await layout(1440,900,'hotspots')
  await layout(320,700,'hotspots-mobile')
  await layout(1440,900)
  const detail=page.locator('.hot-detail')
  async function inspect(id) {
    await page.getByRole('searchbox').fill(id)
    await page.getByRole('button',{name:id,exact:true}).click()
    await page.getByText('Blue tiles show the measured footprint of '+id,{exact:false}).waitFor()
  }
  await inspect('D-002')
  assert.equal(await page.locator('.hotspot-charts figure').last().locator('li').first().textContent(),'Flagged685.7%')
  await detail.getByText('6 of 7 locations (85.7%)').waitFor()
  await detail.getByText(/Fewer than ten/).waitFor()
  assert(!requests.includes('d_stability.json'))
  await detail.getByText('Technical evidence').click()
  await detail.locator('.evidence-list').first().waitFor()
  assert.equal(await detail.locator('.evidence-list').first().locator('div').count(),9)
  await inspect('D-011')
  await detail.getByText(/4,351,225 estimated residents/).waitFor()
  await inspect('D-185')
  await detail.getByText(/4,762,483 estimated residents/).waitFor()
  assert.equal((await detail.locator('p').first().innerText()).split(' · ').length,3)
  await page.waitForTimeout(400)
  await page.locator('.hot-map').screenshot({path:'screenshots/hotspot-detail.png'})
  await page.getByLabel('Zoom in',{exact:true}).click()
  assert.deepEqual(await stats.allTextContents(),['213','12,006','29,366,114','128'])
  assert.equal(await page.getByRole('button',{name:'Primary hotspots',exact:true}).getAttribute('aria-pressed'),'true')
  await page.getByText('Detection method and sensitivity').click()
  await page.getByText(/Parent-aware DBSCAN \(Experiment D\)/).waitFor()
  await page.locator('.hotspots .interpretation tbody').waitFor()
  assert.equal(await page.locator('.hotspots .interpretation tbody tr').count(),6)
  assert(!requests.includes('exploratory.json'))
  await page.getByRole('button',{name:'Exploratory hotspots',exact:true}).click()
  await page.getByLabel('Zoom in',{exact:true}).waitFor()
  assert.deepEqual(await stats.allTextContents(),['146','14,824','31,428,659','0'])
  await inspect('E-001')
  await detail.getByText('Technical evidence').click()
  await detail.locator('.evidence-list').waitFor()
  assert.equal(await detail.locator('.evidence-list div').count(),19)
  await page.getByText('Detection method and sensitivity').click()
  await page.getByText(/HDBSCAN \(Experiment E\)/).waitFor()
  await page.locator('.hotspots .interpretation tbody').waitFor()
  assert.equal(await page.locator('.hotspots .interpretation tbody tr').count(),9)
  await page.getByRole('button',{name:'All hotspots',exact:true}).click()
  await detail.waitFor({state:'hidden'})
  requests.length=0
  console.log('Hotspots D and E, exposure, warnings, cross-district selection and sensitivity passed')
}
async function anomalyChecks() {
  const root = page.locator('.unusual')
  const plot=root.locator('.anomaly-scatter:has(canvas)')
  await plot.waitFor()
  await root.getByLabel('Fit selected geography').waitFor()
  const totals=()=>root.locator('.stat strong').allTextContents()
  assert.deepEqual(await totals(),['734','291','329','114'])
  assert.equal(await root.locator('.heat tbody tr').count(),117)
  assert.equal(await root.locator('.box-row').count(),12)
  assert.deepEqual(await root.locator('.boxes > div:first-child .box-row strong').allTextContents(),['11.71','57.07','40.34','23.15'])
  assert((await root.locator('.overlap').innerText()).includes('126 inside'))
  assert.equal(await page.evaluate(()=>window.testPlot.getOption().series[0].data.length),13928)
  const detail=root.locator('.anomaly-detail')
  const query=root.getByRole('searchbox')
  async function find(id) {
    await query.fill(id)
    await root.locator('tbody button').filter({hasText:id}).click()
    await detail.waitFor()
    await page.waitForFunction(id=>window.testMap.getFilter('linked')[2]===id,id)
  }
  await find('12303133111101')
  await detail.getByText(/Jhal Magsi result changes/).waitFor()
  await detail.getByRole('combobox').selectOption('local')
  await detail.getByText(/other analysed locations within 3 km/).waitFor()
  await detail.getByText('Technical evidence').click()
  await detail.getByText(/IF-A score/).waitFor()
  await page.keyboard.press('Escape')
  await find('12312100332313')
  await detail.getByText('Local comparison unavailable.').waitFor()
  await detail.getByRole('button',{name:'Close'}).click()
  await query.fill('')
  const pixel=await page.evaluate(()=>{
    const chart=window.testPlot
    const point=chart.getOption().series[2].data.sort((a,b)=>b.value[0]-a.value[0])[0]
    const [x,y]=chart.convertToPixel({seriesIndex:2},point.value.slice(0,2))
    return {x,y}
  })
  await plot.click({position:pixel})
  await detail.waitFor()
  await page.waitForFunction(()=>window.testMap.loaded()&&!window.testMap.isMoving()&&window.testMap.queryRenderedFeatures({layers:['linked']}).length)
  await root.locator('.anomaly-map').screenshot({path:'screenshots/unusual-detail.png'})
  await detail.getByRole('button',{name:'Close'}).click()
  await root.locator('.maplibregl-canvas').click()
  await detail.waitFor()
  await page.waitForFunction(()=>window.testPlot.getOption().series.at(-1).data.length===1)
  await root.getByLabel('Fit selected geography').click()
  await detail.waitFor({state:'hidden'})
  await page.waitForFunction(()=>window.testMap.loaded() && !window.testMap.isMoving()
    && window.testMap.getFilter('linked')[2]===''
    && !window.testMap.queryRenderedFeatures({layers:['linked']}).length
    && !window.testPlot.getOption().series.at(-1).data.length)
  await root.locator('.map-canvas[data-full-extent="true"]').waitFor()
  await root.getByLabel('Horizontal').selectOption('latency')
  await page.waitForFunction(()=>window.testPlot.getOption().xAxis[0].name.includes('Latency'))
  await root.getByLabel(/Size unusual/).check()
  await page.waitForFunction(()=>window.testPlot.getOption().series[2].data.some(p=>p.symbolSize!==9))
  await root.locator('.stat').nth(1).click()
  await root.getByLabel('Fit selected geography').waitFor()
  assert.equal(await root.locator('.composition-row').count(),1)
  const filters=root.locator('.explorer-filters select')
  await filters.nth(1).selectOption(data.find(r=>r.name==='Lahore').id)
  await root.getByLabel('Fit selected geography').waitFor()
  await root.getByLabel('Primary hotspot areas').check()
  await page.waitForFunction(()=>window.testMap.loaded()&&window.testMap.queryRenderedFeatures({layers:['primary-areas']}).length)
  await root.getByLabel('Primary hotspot areas').uncheck()
  await root.getByLabel('Primary hotspot areas').check()
  await page.waitForFunction(()=>window.testMap.getLayoutProperty('primary-areas','visibility')==='visible')
  await root.getByText('Reset filters').click()
  await filters.nth(1).selectOption(data.find(r=>r.scope==='district'&&!r.eligible).id)
  await root.getByText(/No locations had enough/).waitFor()
  assert.deepEqual(await totals(),['0','0','0','0'])
  console.log('Unusual categories, scatter and map links, local context, Jhal Magsi, overlay and empty district passed')
}
let server
try {
  await mkdir('screenshots', { recursive: true })
  server = await createServer({
    server: { host: '127.0.0.1', port: 0 },
    plugins: [{
      name: 'smoke-map-access', enforce: 'pre',
      transform(code, id) {
        if (id.endsWith('/AnomalyScatter.tsx')) return code.replace(/chart\.current\s*=\s*plot\b/,'chart.current=window.testPlot=plot')
        if (id.endsWith('/PakistanMap.tsx')) return code.replace('map.current = instance', 'map.current = window.testMap = instance')
      },
    }],
  })
  await server.listen()
  await page.goto(server.resolvedUrls.local[0])
  await verify()
  console.log('Development server and KPIs passed')
  await checkMap()
  requests.length = 0
  await page.evaluate(async () => {
    const api = await import('/src/data.ts')
    const index = await fetch('/data/2025Q1-v1/chunk_index.json').then(r => r.json())
    const [a, b] = await Promise.all([api.districtFootprints(index[0].district_id), api.districtFootprints(index[0].district_id)])
    if (a !== b || a.features.length !== index[0].count) throw Error('Chunk load failed')
  })
  assert.equal(requests.filter(name => name.endsWith('.geojson')).length, 1)
  await page.getByRole('link',{name:'Network Explorer'}).click()
  await explorerChecks()
  await page.getByRole('link',{name:'Performance Hotspots'}).click()
  await page.locator('.hotspots').getByLabel('Zoom in',{exact:true}).waitFor()
  await page.locator('.map-space').scrollIntoViewIfNeeded()
  const primary=JSON.parse(await readFile('../dashboard_export/2025Q1-v1/primary.json','utf8'))
  const markers = async expected => {
    await page.waitForFunction(n=>{
      const hits=window.testMap.queryRenderedFeatures({layers:['analysed']})
      return !hits.some(f=>f.properties.cluster) && new Set(hits.map(f=>f.properties.id)).size===n
    },expected.length)
    const ids=await page.evaluate(()=>window.testMap.queryRenderedFeatures({layers:['analysed']}).map(f=>f.properties.id))
    assert.deepEqual([...new Set(ids)].sort(),expected.map(h=>h.hotspot_id).sort())
  }
  const exclude=page.getByLabel('Hide hotspots with fewer than 10 locations')
  await markers(primary)
  const beforeFilter=await page.evaluate(()=>window.testMap.getZoom())
  await exclude.check()
  await markers(primary.filter(h=>h.distinct_parents>=10))
  await page.getByText('85 of 213 hotspots on map').waitFor()
  const hotspotBars=page.locator('.hotspot-charts figure').last().locator('li')
  assert.deepEqual(await hotspotBars.allTextContents(),['At least one3743.5%','None4856.5%'])
  assert.equal(await page.evaluate(()=>window.testMap.getZoom()),beforeFilter)
  assert.equal(await page.locator('.hotspots tbody tr').count(),213)
  assert.equal(await page.locator('.hotspots dd').first().innerText(),'213')
  await exclude.uncheck()
  assert.deepEqual(await hotspotBars.allTextContents(),['At least one7736.2%','None13663.8%'])
  await markers(primary)
  const h=primary.find(r=>r.hotspot_id==='D-002')
  await page.evaluate(h=>window.testMap.jumpTo({center:[h.centroid_lon,h.centroid_lat],zoom:11}).getZoom(),h)
  await page.waitForFunction(()=>window.testMap.loaded() && window.testMap.queryRenderedFeatures({layers:['analysed']}).some(f=>f.properties.id==='D-002'))
  await page.locator('.maplibregl-canvas').click()
  await page.waitForFunction(()=>window.testMap.loaded() && window.testMap.queryRenderedFeatures({layers:['member-tiles']}).length>0)
  assert.equal(await page.evaluate(()=>new Set(window.testMap.queryRenderedFeatures({layers:['member-tiles']}).map(f=>f.properties.source_quadkey)).size),18)
  console.log('Individual hotspot markers, limited support filter, selection and polygons passed')
  await page.getByRole('link',{name:'Unusual Performance'}).click()
  await anomalyChecks()
  requests.length = 0
  await page.goto('about:blank')
  await server.close()
  server = await preview({ base: '/pakconnect/', preview: { host: '127.0.0.1', port: 0 } })
  const url = server.resolvedUrls.local[0]
  assert(url.endsWith('/pakconnect/'))
  await page.goto(url)
  await verify()
  await layout(1440, 900, 'desktop')
  await checkChart('chart-desktop')
  const zoom = () => page.locator('.map-canvas').evaluate(node => Number(node.dataset.zoom))
  const initial = await zoom()
  for (let i = 0; i < 4; i++) {
    const previous = await zoom()
    await page.getByLabel('Zoom in', { exact: true }).click()
    await page.waitForFunction(z => Number(document.querySelector('.map-canvas').dataset.zoom) > z, previous)
  }
  await page.waitForFunction(() => performance.getEntriesByType('resource').some(item => item.name.endsWith('/districts.geojson')))
  assert.deepEqual(requests.splice(0), ['districts.geojson'])
  const high = await zoom()
  await page.getByLabel('Zoom out', { exact: true }).click()
  await page.waitForFunction(z => Number(document.querySelector('.map-canvas').dataset.zoom) < z, high)
  await page.getByLabel('Reset to Pakistan').click()
  assert(Math.abs(await zoom() - initial) < 0.01)
  await page.getByLabel('Collapse sidebar').click()
  await page.getByLabel('Expand sidebar').click()
  const links = await page.locator('nav:visible a').allTextContents()
  assert.equal(links.length, 6)
  for (const title of [...links.slice(1), links[0]]) {
    await page.getByRole('link', { name: title, exact: true }).click()
    await page.getByRole('heading', { name: title, exact: true }).waitFor()
    if (title === 'Overview') await verify(true)
    else if (title === 'About the Analysis') {
      await page.locator('.method-page').waitFor()
      requests.length=0
    }
    else if (title === 'Investment Opportunities') {
      await page.getByLabel('Fit selected geography').waitFor()
      requests.length=0
    }
    else if (title === 'Unusual Performance') {
      await page.locator('.unusual .anomaly-scatter:has(canvas)').waitFor()
      requests.length=0
    }
    else if (title === 'Performance Hotspots') {
      await page.getByLabel('Zoom in',{exact:true}).waitFor()
      requests.length=0
    }
    else assert.equal(requests.length, 0)
    await page.reload()
    await page.getByRole('heading', { name: title, exact: true }).waitFor()
    if (title === 'Overview') await verify()
    else if (title === 'Performance Hotspots') await hotspotChecks()
    else if (title === 'About the Analysis') await methodologyChecks()
    else if (title === 'Investment Opportunities') {
      const root=page.locator('.investigations')
      await root.getByLabel('Fit selected geography').waitFor()
      assert.deepEqual(requests.splice(0).sort(),['centroids.json','children.json','manifest.json','methodology.json','overview.json','primary.json','regions.geojson'])
      await layout(1440,900,'investigations')
      await layout(320,700,'investigations-mobile')
      await layout(1440,900)
      const stats=()=>root.locator('dd').allTextContents()
      assert.deepEqual(await stats(),['7','1,067,189','213','139'])
      const group=root.locator('.opportunity-filter')
      await group.getByText(/Further Testing Required/).click()
      assert.deepEqual(await stats(),['0','0','139','139'])
      const [testingCsv]=await Promise.all([page.waitForEvent('download'),root.getByText(/Download CSV/).click()])
      const testingRows=(await readFile(await testingCsv.path(),'utf8')).trim().split('\r\n').slice(1)
      assert.equal(testingRows.length,139)
      assert(testingRows.every(line=>line.includes('"Further Testing Required"')))
      await group.getByText(/Investment candidates/).click()
      assert.deepEqual(await stats(),['7','1,067,189','7','0'])
      const shortlist=root.locator('.reach-list tbody button')
      assert.deepEqual((await shortlist.allTextContents()).map(t=>t.slice(-5)),['D-033','D-085','D-052','D-042','D-181','D-043','D-136'])
      const residents=(await root.locator('.reach-row strong').allTextContents()).reduce((n,v)=>n+Number(v.replaceAll(',','')),0)
      assert(Math.abs(residents-1067189)<4)
      await shortlist.first().click()
      assert(await root.getByText('Remove D-033',{exact:false}).isVisible())
      await root.getByLabel('Highlight trade-offs').check()
      assert.match(await root.locator('.review-key').innerText(),/2 on/)
      await group.getByText(/Targeted improvements/).click()
      assert.deepEqual(await stats(),['0','0','7','0'])
      await root.getByRole('button',{name:'Individual locations'}).click()
      await root.getByLabel('Fit selected geography').waitFor()
      assert.deepEqual(await stats(),['187','2,690,117','14,662','5,264'])
      await group.getByText(/Population unknown/).click()
      assert.equal((await stats())[2],'2')
      await group.getByText(/All locations/).click()
      await root.getByLabel('Highlight trade-offs').check()
      assert.match(await root.locator('.review-key').innerText(),/12 on/)
      const bars=root.locator('.reason')
      assert.deepEqual(await bars.locator('strong').allTextContents(),['2,953','1,351','1,336','2,060','86','2,904'])
      await bars.first().click()
      await bars.nth(1).click()
      assert.equal((await stats())[2],'3,483')
      await root.getByLabel('Investigation reasons').selectOption('all')
      assert.equal((await stats())[2],'821')
      const combo=root.locator('.upset button').first()
      const count=await combo.locator('b').innerText()
      await combo.click()
      assert.equal((await stats())[2],count)
      const [csv]=await Promise.all([page.waitForEvent('download'),root.getByText(/Download CSV/).click()])
      const lines=(await readFile(await csv.path(),'utf8')).trim().split('\r\n')
      assert.equal(lines.length,Number(count)+1)
      assert.match(lines[0],/pareto_mean/)
      await root.getByText('Reset filters').click()
      await root.getByRole('button',{name:'Performance hotspots',exact:true}).click()
      await root.getByLabel('Fit selected geography').waitFor()
      assert.deepEqual(await stats(),['7','1,067,189','213','139'])
      assert.deepEqual(await bars.locator('strong').allTextContents(),['40','20','54','165','20','66'])
      const boxes=root.getByLabel(/^Compare D-/)
      for(let i=0;i<3;i++) await boxes.nth(i).check()
      assert(await boxes.nth(3).isDisabled())
      await root.getByLabel('Fit selected geography').click()
      assert.equal(await boxes.first().isChecked(),false)
      await root.locator('.district-grid button').first().click()
      assert.equal(await root.locator('.district-grid button').count(),1)
      await root.getByLabel('Fit selected geography').waitFor()
      requests.length=0
    }
    else if (title === 'Unusual Performance') {
      await page.locator('.unusual .anomaly-scatter:has(canvas)').waitFor()
      await page.getByLabel('Fit selected geography').waitFor()
      assert.deepEqual(requests.splice(0).sort(),['centroids.json','evidence.json','manifest.json','overview.json','regions.geojson'])
      await layout(1440,900,'unusual')
      await layout(320,700,'unusual-mobile')
      assert(await page.locator('.heat').evaluate(el=>el.scrollWidth<=el.clientWidth))
      await layout(1440,900)
    }
    else if (title === 'Network Explorer') {
      await page.getByLabel('Fit selected geography').waitFor()
      assert.deepEqual(requests.splice(0).sort(), ['centroids.json','manifest.json','overview.json','regions.geojson'])
      await layout(1440,900,'explorer')
      await layout(320,700,'explorer-mobile')
      await layout(1440,900)
    }
    else assert.equal(requests.length, 0)
  }
  await layout(768, 1024)
  await layout(320, 700)
  await checkChart('chart-mobile')
  await layout(390, 844, 'mobile')
  const toggle = page.getByLabel('Open navigation')
  await toggle.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  assert(await toggle.evaluate(node => node === document.activeElement))
  await toggle.click()
  await page.getByRole('link', { name: 'Performance Hotspots' }).click()
  await page.getByRole('heading', { name: 'Performance Hotspots' }).waitFor()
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

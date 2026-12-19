import type { Place } from './footprints'
import type { FeatureCollection, Point } from 'geojson'
import { levels } from './data'

export const metrics = { down: 'Download', up: 'Upload', latency: 'Latency', profile: 'Profile', reliability: 'Reliability' }
export type Metric = keyof typeof metrics
export type Numeric = 'down' | 'up' | 'latency'
export const numeric: Numeric[] = ['down', 'up', 'latency']
export const unit = (key: Numeric) => key === 'latency' ? 'ms' : 'Mbps'
export const rank = (row: Place) => levels.findIndex(label => label === row.reliability)
export function quantile(sorted: number[], fraction: number) {
  const index = (sorted.length - 1) * fraction
  const lo = Math.floor(index)
  return sorted[lo] + (sorted[Math.ceil(index)] - sorted[lo]) * (index - lo)
}
export const sortedValues = (rows: Place[], k: Numeric) => rows.map(row => row[k]).sort((a,b) => a-b)
export function median(rows: Place[], k: Numeric) {
  return rows.length ? quantile(sortedValues(rows,k), 0.5) : null
}

export const blues = ['#b5d9f5','#80b4e9','#4b8bd7','#304db5','#18276c']
const orange = ['#f7dbaf','#f6b56c','#e98540','#c45224','#842f17']
export const confidence = ['#8995a8',blues[1],blues[3],blues[4]]
export const performanceScale = ['#328579','#80b2a4','#dcc8ad','#d6906f','#bd5b43']
export function nationalScales(rows: Place[]) {
  const eligible = rows.filter(row => row.profile !== 'insufficient')
  function scale(key: Numeric) {
    const values = sortedValues(eligible, key)
    const cuts = [0.2,0.4,0.6,0.8].map(p => quantile(values,p))
    return { cuts, colors: key === 'latency' ? orange : blues }
  }
  return { down: scale('down'), up: scale('up'), latency: scale('latency') }
}
export type Scales = ReturnType<typeof nationalScales>
export type ExplorerMap = { rows: Place[]; metric: Metric; scales: Scales; district: string }

export function shade(value: number, scale: Scales[Numeric]) {
  return scale.colors[scale.cuts.filter(cut => value >= cut).length]
}
export function placeColors(place: Place, scales: Scales) {
  return {
    down: shade(place.down, scales.down), up: shade(place.up, scales.up), latency: shade(place.latency, scales.latency),
    profile: place.profile === 'insufficient' ? confidence[0] : performanceScale[place.profile === 'lower' ? 4 : 0],
    reliability: confidence[rank(place)],
  }
}

// Fixed Web Mercator grid at each integer zoom. Always aggregate the original locations.
export function explorerPoints(rows: Place[], zoom: number, scales: Scales): FeatureCollection<Point> {
  const cells = new Map<string, Place[]>()
  const units = 512 * 2 ** zoom / 48
  for (const place of rows) {
    const x = Math.floor((place.lng + 180) / 360 * units)
    const y = Math.floor((1 - Math.asinh(Math.tan(place.lat * Math.PI / 180)) / Math.PI) / 2 * units)
    const id = zoom >= 10 ? place.id : x + ',' + y
    const cell = cells.get(id)
    if (cell) cell.push(place)
    else cells.set(id,[place])
  }
  return { type: 'FeatureCollection', features: Array.from(cells, ([id, group]) => {
    const n = group.length
    const first = group[0]
    const geometry: Point = { type: 'Point', coordinates: n === 1 ? [first.lng, first.lat] :
      [group.reduce((s,p) => s+p.lng,0)/n, group.reduce((s,p) => s+p.lat,0)/n] }
    if (n === 1) return { type: 'Feature', geometry, properties: { key: first.id, ...placeColors(first, scales) } }
    const eligible = group.filter(r => r.profile !== 'insufficient').length
    const low = group.filter(r => r.profile === 'lower').length
    const values = Object.fromEntries(numeric.flatMap(k => {
      const value = median(group,k)!
      return [[k, shade(value, scales[k])], [k+'Value', value]]
    }))
    const band = (fraction: number) => Math.min(4,Math.floor(5*fraction))
    return { type: 'Feature', geometry, properties: {
      ...values, cluster: true, cluster_id: id, point_count: n, point_count_abbreviated: n >= 1000 ? (n/1000).toFixed(1)+'k' : String(n),
      eligible, low, profile: eligible ? performanceScale[band(low/eligible)] : confidence[0],
      reliability: eligible ? blues[band(eligible/n)] : confidence[0],
    } }
  }) }
}

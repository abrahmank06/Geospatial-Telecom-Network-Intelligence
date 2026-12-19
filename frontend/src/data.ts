declare const __SNAPSHOT__: string
import type { FeatureCollection, Polygon, MultiPolygon } from 'geojson'
const base = new URL(import.meta.env.BASE_URL + 'data/' + __SNAPSHOT__ + '/', document.baseURI)
const cache = new Map<string, Promise<unknown>>()

type Row = Record<string, unknown>
type Asset = { path: string; count: number }
type Manifest = { assets: Record<string, Asset>; period: string; chunk_index: string }
export const levels = ['Very low', 'Low', 'Moderate', 'Higher'] as const
export type Overview = { scope: string; id: string; name: string; eligible: number; lower: number; primary_count: number
  adverse: number; population: number | null; eligible_population: number | null; national_population: number | null
  area: number; eligible_area: number; boundary_area: number; missing_population: number
  parents: number; higher: number; reliability: Partial<Record<typeof levels[number], number>> }
type Chunk = Asset & { district_id: string; bbox: number[] }
type Geometry = FeatureCollection<Polygon | MultiPolygon, { source_quadkey: string }>
type Location = Row & { quadkey: string; population: number | null; network_profile: string | null
  tests: number; devices_lower_bound: number; devices_upper_bound: number; measured_child_tiles: number
  zoom_level: number; pakistan_area_km2: number; population_valid_area_fraction: number | null }
type Child = Row & { source_quadkey: string; adaptive_key: string; population: number | null; district_id: string }
type Tables = {
  units: Location; children: Child; evidence: Row & {quadkey: string; anomaly_flag: boolean
    anomaly_type: string | null; ifa_percentile: number; ifc_percentile: number | null
    d_member_child_fraction: number; e_member_child_fraction: number }
  primary: Row & {hotspot_id: string}; exploratory: Row & {hotspot_id: string}
}

function record(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}
function validAsset(value: unknown): value is Asset {
  return record(value) && typeof value.path === 'string' &&
    /^(footprints\/)?[\w-]+\.(geo)?json$/.test(value.path) && count(value.count)
}

function request<T>(path: string, parse: (data: unknown) => T): Promise<T> {
  const pending = cache.get(path)
  if (pending) return pending as Promise<T>
  const task = fetch(new URL(path, base)).then(response => {
    if (!response.ok) throw Error('Dataset unavailable')
    return response.json()
  }).then(parse).catch(error => {
    cache.delete(path)
    throw error
  })
  cache.set(path, task)
  return task
}

export function manifest() {
  return request('manifest.json', (data): Manifest => {
    if (!record(data) || data.snapshot !== __SNAPSHOT__ || data.period !== '2025Q1' ||
        data.schema_version !== '1.0.0' || !record(data.assets) ||
        !Object.values(data.assets).every(validAsset) || !validAsset(data.assets.overview) ||
        !validAsset(data.assets.chunk_index) || data.chunk_index !== data.assets.chunk_index.path)
      throw Error('Invalid release')
    return data as Manifest
  })
}

async function rows<T>(name: string, valid: (row: Row) => boolean) {
  const asset = (await manifest()).assets[name]
  if (!asset) throw Error('Dataset missing')
  return request(asset.path, data => {
    if (!Array.isArray(data) || data.length !== asset.count || !data.every(row => record(row) && valid(row)))
      throw Error('Incomplete data')
    return data as T[]
  })
}

function validDistribution(row: Row) {
  const counts = row.reliability
  if (!record(counts) || !count(row.parents) || !count(row.higher) || !count(row.lower)
    || row.lower + row.higher !== row.eligible) return false
  let total = 0
  for (const level of levels) {
    const value = level in counts ? counts[level] : 0
    if (!count(value)) return false
    total += value
  }
  return total === row.parents && total - Number(counts['Very low'] ?? 0) === row.eligible
}

function overviewRows() {
  return rows<Overview>('overview', row => typeof row.id === 'string' && typeof row.scope === 'string' && typeof row.name === 'string'
    && count(row.eligible) && count(row.primary_count) && validDistribution(row)
    && count(row.adverse) && row.adverse <= row.eligible && count(row.missing_population)
    && [row.area, row.eligible_area, row.boundary_area].every(Number.isFinite)
    && [row.population, row.eligible_population, row.national_population].every(n => n === null || Number.isFinite(n)))
}

export async function overview() {
  const all = await overviewRows()
  const national = all.filter(row => row.scope === 'national' && row.id === 'PAK')
  if (national.length !== 1) {
    cache.delete((await manifest()).assets.overview.path)
    throw Error('National summary unavailable')
  }
  const regions = all.filter(row => row.scope === 'region').sort((a,b) => a.name.localeCompare(b.name))
  return [national[0], ...regions]
}

export function records<K extends keyof Tables>(name: K) {
  return rows<Tables[K]>(name, row => {
    if (name === 'evidence') return typeof row.quadkey === 'string'
    if (name === 'primary' || name === 'exploratory') return typeof row.hotspot_id === 'string'
    if (row.population !== null && !Number.isFinite(row.population)) return false
    if (name === 'children') return typeof row.source_quadkey === 'string' && typeof row.adaptive_key === 'string'
    return typeof row.quadkey === 'string' && (row.network_profile === null || typeof row.network_profile === 'string')
  })
}

export async function centroids() {
  const asset = (await manifest()).assets.centroids
  return request(asset.path, data => {
    if (!record(data) || !Array.isArray(data.columns) || !Array.isArray(data.rows) || data.rows.length !== asset.count)
      throw Error('Map data unavailable')
    const columns = data.columns
    const keys = ['quadkey', 'district_id', 'centroid_lon', 'centroid_lat', 'meets_modelling_threshold',
      'network_profile', 'avg_d_mbps', 'avg_u_mbps', 'avg_lat_ms', 'observation_reliability', 'region_id']
    const positions = keys.map(k => columns.indexOf(k))
    const seen = new Set<string>()
    return data.rows.map(row => {
      if (!Array.isArray(row) || row.length !== columns.length) throw Error('Invalid location')
      const [id, district, lng, lat, eligible, profile, down, up, latency, reliability, region] = positions.map(i => row[i])
      const lower = profile === 'Lower Network Performance'
      if (typeof id !== 'string' || seen.has(id) || typeof district !== 'string' || typeof reliability !== 'string'
          || typeof region !== 'string' || ![lng, lat, down, up, latency].every(Number.isFinite) || typeof eligible !== 'boolean'
          || !levels.some(level => level === reliability) || eligible !== (reliability !== 'Very low')
          || (eligible ? !lower && profile !== 'Higher Network Performance' : profile !== null))
        throw Error('Invalid map location')
      seen.add(id)
      return { id: String(id), district: String(district), region, lng: Number(lng), lat: Number(lat),
        down: Number(down), up: Number(up), latency: Number(latency), reliability: String(reliability),
        profile: !eligible ? 'insufficient' as const : lower ? 'lower' as const : 'higher' as const }
    })
  })
}

export async function districtNames() {
  const overview = await overviewRows()
  return new Map(overview.filter(row => row.scope === 'district').map(row => [row.id, row.name]))
}

type Boundaries = FeatureCollection<Polygon | MultiPolygon, { shapeID: string; shapeName: string }>

export async function boundaries(level: 'regions' | 'districts') {
  const asset = (await manifest()).assets[level]
  if (!validAsset(asset)) throw Error('Boundary file missing')
  return request(asset.path, (data): Boundaries => {
    if (!record(data) || data.type !== 'FeatureCollection' || !Array.isArray(data.features) ||
        !data.features.length || data.features.length !== asset.count ||
        !data.features.every(f => typeof f?.properties?.shapeID === 'string' &&
          typeof f.properties.shapeName === 'string' && ['Polygon', 'MultiPolygon'].includes(f.geometry?.type) &&
          Array.isArray(f.geometry.coordinates) && f.geometry.coordinates.length))
      throw Error('Invalid administrative boundaries')
    return { type: 'FeatureCollection', features: data.features }
  })
}

export function chunkIndex() {
  return rows<Chunk>('chunk_index', row => typeof row.district_id === 'string'
    && Array.isArray(row.bbox) && row.bbox.length === 4 && row.bbox.every(Number.isFinite) && validAsset(row))
}

export async function districtFootprints(id: string) {
  const release = await manifest()
  const chunks = await chunkIndex()
  const chunk = chunks.find(item => item.district_id === id)
  if (!chunk || release.assets['footprints/' + id]?.path !== chunk.path) throw Error('District unavailable')
  return request(chunk.path, data => {
    if (!record(data) || data.type !== 'FeatureCollection' || !Array.isArray(data.features) ||
        data.features.length !== chunk.count || !data.features.every(f => typeof f?.properties?.source_quadkey === 'string'
        && ['Polygon', 'MultiPolygon'].includes(f.geometry?.type) && Array.isArray(f.geometry.coordinates)))
      throw Error('Invalid district geometry')
    return { type: 'FeatureCollection', features: data.features } satisfies Geometry
  })
}

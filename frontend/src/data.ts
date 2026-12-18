declare const __SNAPSHOT__: string
const base = new URL(import.meta.env.BASE_URL + 'data/' + __SNAPSHOT__ + '/', document.baseURI)
const cache = new Map<string, Promise<unknown>>()

type Row = Record<string, unknown>
type Asset = { path: string; count: number }
type Manifest = { assets: Record<string, Asset>; period: string; chunk_index: string }
export type Overview = { scope: string; id: string; eligible: number; lower: number; primary_count: number }
type Chunk = Asset & { district_id: string; bbox: number[] }
type Geometry = { type: 'FeatureCollection'; features: { properties: { source_quadkey: string }; geometry: Row }[] }
type Location = Row & { quadkey: string; population: number | null; network_profile: string | null }
type Child = Row & { source_quadkey: string; adaptive_key: string; population: number | null }
type Tables = {
  units: Location; children: Child; evidence: Row & {quadkey: string}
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

export async function nationalOverview() {
  const all = await rows<Overview>('overview', row => typeof row.id === 'string' && typeof row.scope === 'string'
    && count(row.eligible) && count(row.lower) && row.lower <= row.eligible && count(row.primary_count))
  const national = all.filter(row => row.scope === 'national' && row.id === 'PAK')
  if (national.length !== 1) {
    cache.delete((await manifest()).assets.overview.path)
    throw Error('National summary unavailable')
  }
  return national[0]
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
    const key = columns.indexOf('quadkey')
    if (!data.rows.every(row => Array.isArray(row) && row.length === columns.length && typeof row[key] === 'string'
        && Number.isFinite(row[columns.indexOf('centroid_lon')]) && Number.isFinite(row[columns.indexOf('centroid_lat')])))
      throw Error('Invalid map locations')
    return { columns: columns as string[], rows: data.rows as unknown[][] }
  })
}

export async function districtFootprints(id: string) {
  const release = await manifest()
  const chunks = await rows<Chunk>('chunk_index', row => typeof row.district_id === 'string'
    && Array.isArray(row.bbox) && row.bbox.length === 4 && row.bbox.every(Number.isFinite) && validAsset(row))
  const chunk = chunks.find(item => item.district_id === id)
  if (!chunk || release.assets['footprints/' + id]?.path !== chunk.path) throw Error('District unavailable')
  return request(chunk.path, data => {
    if (!record(data) || data.type !== 'FeatureCollection' || !Array.isArray(data.features) ||
        data.features.length !== chunk.count || !data.features.every(f => typeof f?.properties?.source_quadkey === 'string'
        && ['Polygon', 'MultiPolygon'].includes(f.geometry?.type) && Array.isArray(f.geometry.coordinates)))
      throw Error('Invalid district geometry')
    return data as Geometry
  })
}

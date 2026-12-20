declare const __SNAPSHOT__: string
import type { FeatureCollection, Polygon, MultiPolygon } from 'geojson'
const base = new URL(import.meta.env.BASE_URL + 'data/' + __SNAPSHOT__ + '/', document.baseURI)
const cache = new Map<string, Promise<unknown>>()

type Row = Record<string, unknown>
type Asset = { path: string; count: number }
type Manifest = { snapshot:string; validation:string; assets: Record<string, Asset>; period: string; chunk_index: string }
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
export type Child = Row & { source_quadkey: string; adaptive_key: string; population: number | null; district_id: string
  tests:number
  d_hotspot_id: string | null; e_hotspot_id: string | null; parent_aware_status: string | null; parent_support: number | null }
export type Hotspot = Row & {
  hotspot_id: string; centroid_lon: number; centroid_lat: number; original_measured_tiles: number
  population: number | null; measured_area_km2: number; adverse_parents: number; adverse_pct: number
  parent_concentration_ratio: number; child_concentration_ratio: number; support_warning_lt10: boolean
  distinct_parents_low: number; distinct_parents_moderate: number; distinct_parents_higher: number
  median_anomaly_percentile: number; max_anomaly_percentile: number
}
type Scenario = { experiment: string; hotspots: number; child_membership_jaccard: number; footprint_jaccard: number }
type Tables = {
  units: Location; children: Child; evidence: Row & {quadkey: string; anomaly_flag: boolean
    anomaly_type: string | null; ifa_percentile: number; ifc_percentile: number | null
    d_member_child_fraction: number; e_member_child_fraction: number }
  primary: Hotspot; exploratory: Hotspot
  d_stability: Row & {hotspot_id:string}
  e_support: {hotspot_id:string; quadkey:string; membership_probability:number}
  D_sensitivity: Scenario; E_sensitivity: Scenario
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
        data.schema_version !== '1.0.0' || typeof data.validation!=='string' || !record(data.assets) ||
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
      && (row.anomaly_type === null || ['Adverse','Favourable','Mixed'].some(type=>row.anomaly_type===type))
      && row.anomaly_flag === (row.anomaly_type !== null) && row.adverse_anomaly === (row.anomaly_type === 'Adverse')
      && [row.ifa_percentile,row.ifa_anomaly_score,row.d_member_child_fraction,row.e_member_child_fraction,
        row.tag_download_adverse_percentile,row.tag_upload_adverse_percentile,row.tag_latency_adverse_percentile].every(Number.isFinite)
      && (row.ifc_percentile === null || Number.isFinite(row.ifc_percentile))
    if (name === 'D_sensitivity' || name === 'E_sensitivity') return typeof row.experiment === 'string'
      && count(row.hotspots) && [row.child_membership_jaccard,row.footprint_jaccard].every(Number.isFinite)
    if (name === 'd_stability') return typeof row.hotspot_id === 'string'
    if (name === 'e_support') return typeof row.hotspot_id === 'string' && typeof row.quadkey === 'string'
      && Number.isFinite(row.membership_probability)
    if (row.population !== null && !Number.isFinite(row.population)) return false
    if (name === 'primary' || name === 'exploratory') {
      const primary = name === 'primary'
      const n = primary ? row.distinct_parents : row.distinct_adaptive_parents
      const fields = primary ? ['median_parent_avg_d_mbps','median_parent_avg_u_mbps','median_parent_avg_lat_ms','core_children','hdbscan_overlap_children']
        : ['parent_median_avg_d_mbps','parent_median_avg_u_mbps','parent_median_avg_lat_ms','persistence','mean_membership_probability']
      return typeof row.hotspot_id === 'string' && row.hotspot_id.startsWith(primary ? 'D-' : 'E-')
        && count(n) && n > 0 && count(row.adverse_parents) && row.adverse_parents <= n
        && row.support_warning_lt10 === (n < 10) && count(row.original_measured_tiles)
        && count(row.distinct_parents_low) && count(row.distinct_parents_moderate) && count(row.distinct_parents_higher)
        && row.distinct_parents_low + row.distinct_parents_moderate + row.distinct_parents_higher === n
        && [...fields,'centroid_lon','centroid_lat','measured_area_km2','adverse_pct','parent_concentration_ratio',
          'child_concentration_ratio','median_anomaly_percentile','max_anomaly_percentile'].every(key=>Number.isFinite(row[key]))
    }
    if (name === 'children') return typeof row.source_quadkey === 'string' && typeof row.adaptive_key === 'string'
      && count(row.tests) && typeof row.district_id==='string' && (row.d_hotspot_id===null || typeof row.d_hotspot_id==='string')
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

export async function methodology() {
  const asset=(await manifest()).assets.methodology
  return request(asset.path, data=>{
    if(!record(data) || !record(data.investigation) || !record(data.pareto)) throw Error('Missing methodology')
    const info=data.investigation
    function definitions(group:unknown) {
      if(!record(group)) throw Error('Invalid tag group')
      return Object.values(group).map(rule=>{
        if(!record(rule) || typeof rule.column!=='string' || typeof rule.definition!=='string') throw Error('Invalid rule')
        return {key:rule.column,definition:rule.definition}
      })
    }
    if(![info.parents_population_cutoff,info.hotspots_population_cutoff,info.adverse_pct_cutoff].every(Number.isFinite)
      || typeof data.pareto.mean!=='string') throw Error('Missing thresholds')
    if(data.snapshot!==__SNAPSHOT__ || data.period!=='2025Q1' || !Array.isArray(data.sources) ||
      data.sources.length!==3 || !data.sources.every(s=>typeof s==='string') ||
      !record(data.models)|| !record(data.reliability)||!record(data.validation)||!record(data.validation.stage1))
      throw Error('Incomplete methodology')
    const {KMeans,D,E,IF}=data.models
    const minima=data.reliability.minimum_tests_and_device_upper_bound
    const audit=data.validation.stage1
    if(!record(minima)||!record(KMeans)||!record(D)||!record(E)||!record(IF)||!record(IF.forest_parameters)
      ||!count(audit.PASS)||!count(audit.WARN)||typeof KMeans.silhouette!=='number'||!Number.isFinite(KMeans.silhouette)
      ||![KMeans.k,D.epsilon_km,D.min_distinct_parents,E.min_cluster_size,E.min_samples,IF.forest_parameters.n_estimators].every(count))
      throw Error('Invalid analysis settings')
    const confidence=levels.slice(1).map(level=>{
      const pair=minima[level]
      if(!Array.isArray(pair)||pair.length!==2||!pair.every(count))throw Error('Invalid confidence thresholds')
      return {level,tests:pair[0],devices:pair[1]}
    })
    return {sources:data.sources as string[],confidence,passes:audit.PASS,warnings:audit.WARN,
      silhouette:KMeans.silhouette,k:Number(KMeans.k),radius:Number(D.epsilon_km),support:Number(D.min_distinct_parents),
      size:Number(E.min_cluster_size),samples:Number(E.min_samples),trees:Number(IF.forest_parameters.n_estimators),
      locations:definitions(info.parents),hotspots:definitions(info.hotspots),
      locationCutoff:Number(info.parents_population_cutoff), hotspotCutoff:Number(info.hotspots_population_cutoff),
      adverseCutoff:Number(info.adverse_pct_cutoff),mean:data.pareto.mean}
  })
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

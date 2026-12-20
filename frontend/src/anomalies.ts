import { centroids, districtNames, overview, records } from './data'
import type { Place } from './footprints'
import type { Numeric } from './metrics'

export const kinds = ['Adverse','Favourable','Mixed'] as const
export type Kind = typeof kinds[number]
export type Focus = Kind | 'All'
export const labels = { Adverse:'Unusually poor', Favourable:'Unusually strong', Mixed:'Mixed', Typical:'Typical' }
export const palette = { Adverse:'#bd5039', Favourable:'#167b70', Mixed:'#7951b8', Typical:'#8896ad' }
export const fmt = (n:number) => n.toLocaleString('en-US')
export const percent = (n:number,total:number) => total ? (100*n/total).toFixed(1)+'%' : 'Unavailable'
export const adverseFields: Record<Numeric,string> = {
  down:'tag_download_adverse_percentile',up:'tag_upload_adverse_percentile',latency:'tag_latency_adverse_percentile',
}

export async function loadAnomalies() {
  const [places,evidence,names,regions] = await Promise.all([centroids(),records('evidence'),districtNames(),overview()])
  const lookup = new Map(evidence.map(e=>[e.quadkey,e]))
  const eligible = places.filter(p=>p.profile!=='insufficient')
  if (lookup.size!==evidence.length || eligible.length!==lookup.size || eligible.length!==regions[0].eligible)
    throw Error('Unexpected evidence count')
  const rows = eligible.map(p=>{
    const e = lookup.get(p.id)
    if (!e || !names.has(p.district)) throw Error('Missing evidence')
    return {...p, name:names.get(p.district)!, evidence:e, kind:(e.anomaly_type ?? 'Typical') as Kind|'Typical'}
  })
  if (rows.filter(r=>r.kind==='Adverse').length!==regions[0].adverse) throw Error('Unexpected adverse count')
  const districts = Array.from(new Map(places.map(p=>[p.district,p.region])), ([id,region])=>({id,region,name:names.get(id)!}))
    .sort((a,b)=>a.name.localeCompare(b.name))
  return {rows,districts,regions}
}
export type Dataset = Awaited<ReturnType<typeof loadAnomalies>>
export type Observation = Dataset['rows'][number]
export type Flagged = Observation & {kind:Kind}
export const flagged = (row:Observation):row is Flagged => row.kind!=='Typical'
export const groups = (focus:Focus) => kinds.filter(k=>focus==='All'||focus===k)

// Descriptive distance between reported centres. The saved local model is never recalculated.
export function nearby(p:Place,all:Observation[]) {
  const rad = Math.PI/180
  return all.filter(q=>{
    if (q.id===p.id || Math.abs(p.lat-q.lat)>0.028) return false
    const a = Math.sin((p.lat-q.lat)*rad/2)**2 +
      Math.cos(p.lat*rad)*Math.cos(q.lat*rad)*Math.sin((p.lng-q.lng)*rad/2)**2
    return 12742*Math.asin(Math.sqrt(a))<=3
  })
}

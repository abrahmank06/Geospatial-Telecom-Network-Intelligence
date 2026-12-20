import { centroids, districtNames, investigationRules, overview, records } from './data'

export type Mode = 'locations'|'hotspots'
const names:Record<string,string> = {
  tag_multi_metric:'Multiple performance issues',tag_single_extreme:'One extremely poor measure',
  tag_high_exposure:'High population exposure',tag_concentrated:'Concentrated problems',
  tag_isolated:'Isolated poor performance',tag_adverse_concentration:'Many unusually poor results',
  tag_verify:'Measurements need checking',
}
export type Reason = {key:string;label:string;definition:string}
export const severityCutoff=75
export const categories={
  candidate:{label:'Investment candidates',color:'#bb392c'},
  targeted:{label:'Targeted improvements',color:'#cf780c'},
  monitor:{label:'Monitor demand',color:'#3556bd'},
  routine:{label:'Routine monitoring',color:'#8192ab'},
  verify:{label:'Further Testing Required',color:'#7545a2'},
  unknown:{label:'Population unknown',color:'#303745'}
}
export type Category=keyof typeof categories
export function classify(r:Item,cutoff:number):Category {
  if(r.population===null)return 'unknown'
  if(has(r,'tag_verify')||has(r,'support_warning_lt10')||r.confidence==='Low')return 'verify'
  const exposed=r.population>=cutoff
  if(r.severity>=severityCutoff)return exposed?'candidate':'targeted'
  return exposed?'monitor':'routine'
}
export type Item = {
  residentsByDistrict?:Map<string,number>
  id:string; districts:string[]; name:string; lng:number;lat:number;population:number|null;tests:number
  down:number;up:number;latency:number; confidence:string; severity:number; raw:Record<string,unknown>
}
export const trade=(r:Item)=>r.raw.pareto_mean===true
export const has=(r:Item,k:string)=>r.raw[k]===true
export const signature=(r:Item,reasons:Reason[])=>reasons.map(({key})=>r.raw[key]===null?'?':has(r,key)?'1':'0').join('')
export const fmt=(n:number|null)=>n===null?'Unavailable':Math.round(n).toLocaleString('en-US')
export function matches(r:Item,keys:string[],all:boolean) {
  return !keys.length || (all ? keys.every(k=>has(r,k)) : keys.some(k=>has(r,k)))
}
export const supportCount=(r:Item)=>Number(r.raw.distinct_parents)
export function verification(r:Item) {
  if(!has(r,'tag_verify')) return 'No verification flag'
  if(r.raw.hotspot_id) return r.raw.distinct_parents_low+' of '+supportCount(r)+' contributing locations have Low confidence.'
  const triggers=[has(r,'tag_multi_metric') && 'multiple issues',has(r,'any_extreme') && 'an extreme measure',
    has(r,'adverse_anomaly') && 'unusually poor performance',r.raw.network_profile==='Lower Network Performance' && 'lower performance']
  return 'Low confidence with '+triggers.filter(Boolean).join(', ')+'.'
}

async function locations(places:Awaited<ReturnType<typeof centroids>>,districts:Map<string,string>):Promise<Item[]> {
  const [units,evidence]=await Promise.all([records('units'),records('evidence')])
  const lookup=new Map(units.map(u=>[u.quadkey,u]))
  const flags=new Map(evidence.map(e=>[e.quadkey,e]))
  const rows=places.filter(p=>p.profile!=='insufficient').map(p=>{
    const u=lookup.get(p.id), e=flags.get(p.id)
    if(!u||!e||!Number.isSafeInteger(u.tests)) throw Error('Missing measured location')
    return {id:p.id,districts:[p.district],name:districts.get(p.district)!,lng:p.lng,lat:p.lat,
      population:u.population,tests:u.tests,down:p.down,up:p.up,latency:p.latency,confidence:p.reliability,
      severity:Number(e.severity_mean),raw:{...e,network_profile:u.network_profile}}
  })
  if(rows.length!==evidence.length) throw Error('Unmatched locations')
  return rows
}

async function hotspots(districts:Map<string,string>):Promise<Item[]> {
  const [primary,children]=await Promise.all([records('primary'),records('children')])
  const members=new Map<string,{districts:Set<string>;residents:Map<string,number>;tests:number;missing:number;count:number}>()
  const seen=new Set<string>()
  for(const t of children) {
    if(!t.d_hotspot_id) continue
    if(seen.has(t.source_quadkey)) throw Error('Repeated hotspot tile')
    seen.add(t.source_quadkey)
    const m=members.get(t.d_hotspot_id)??{districts:new Set<string>(),residents:new Map<string,number>(),tests:0,missing:0,count:0}
    m.districts.add(t.district_id)
    if(t.population!==null)m.residents.set(t.district_id,(m.residents.get(t.district_id)??0)+t.population)
    m.tests+=t.tests
    m.count++
    if(t.population===null)m.missing++
    members.set(t.d_hotspot_id,m)
  }
  return primary.map(h=>{
    const m=members.get(h.hotspot_id)
    if(!m||m.count!==h.original_measured_tiles) throw Error('Incomplete hotspot')
    const ids=[...m.districts].sort()
    if(h.population!==null && Math.abs([...m.residents.values()].reduce((a,b)=>a+b,0)-h.population)>0.01)throw Error('District population mismatch')
    return {residentsByDistrict:m.residents,id:h.hotspot_id,districts:ids,name:ids.map(id=>districts.get(id)).join(', '),
      lng:h.centroid_lon,lat:h.centroid_lat,population:h.population,tests:m.tests,
      down:Number(h.median_parent_avg_d_mbps),up:Number(h.median_parent_avg_u_mbps),latency:Number(h.median_parent_avg_lat_ms),
      confidence:h.support_warning_lt10?'Under 10':'10 or more',severity:Number(h.severity_mean),raw:{...h,missing_population_tiles:m.missing}}
  })
}

export async function loadReview(mode:Mode) {
  const [places,regions,districts,rules]=await Promise.all([centroids(),overview(),districtNames(),investigationRules()])
  const parents=new Map(places.map(p=>[p.district,p.region]))
  const options=[...districts].map(([id,name])=>({id,name,region:parents.get(id)!})).sort((a,b)=>a.name.localeCompare(b.name))
  const reasons=rules[mode].map(rule=>({...rule,label:names[rule.key]}))
  const rows=mode==='locations'?await locations(places,districts):await hotspots(districts)
  const flags=[...reasons.map(r=>r.key),'pareto_raw','pareto_max','pareto_mean',...(mode==='hotspots'?['pareto_concentration']:[])]
  if(new Set(rows.map(r=>r.id)).size!==rows.length || new Set(reasons.map(r=>r.key)).size!==6 || reasons.length!==6 || reasons.some(r=>!r.label) || rows.some(r=>
    ['download','upload','latency'].some(k=>!Number.isFinite(r.raw['tag_'+k+'_adverse_percentile'])) ||
    r.districts.some(id=>!parents.has(id)) || !Number.isFinite(r.raw.severity_mean) || r.severity<0 || r.severity>100 ||
    flags.some(k=>typeof r.raw[k]!=='boolean' && !(r.raw[k]===null && r.population===null && (k==='tag_high_exposure'||k.startsWith('pareto_'))))))
    throw Error('Invalid investigation evidence')
  const cutoff=mode==='hotspots'?rules.hotspotCutoff:rules.locationCutoff
  return {rows:rows.map(r=>({...r,category:classify(r,cutoff)})),regions,options,reasons,rules,cutoff}
}
export type Review = Awaited<ReturnType<typeof loadReview>>

function cell(value:unknown) {
  if(value==null) return ''
  const text=typeof value==='string' && /^\s*[=+@-]/.test(value)?"'"+value:String(value)
  return '"'+text.replaceAll('"','""')+'"'
}
export type Screened=Review['rows'][number]
export function download(rows:Screened[],scope:{mode:Mode;category:string;severity_cutoff:number;population_cutoff:number;region:string;district:string;match:string;filters:string},reasons:Reason[]) {
  if(!rows.length)return
  const evidence=[...reasons.map(r=>r.key),'severity_mean','severity_max','pareto_mean','pareto_max','pareto_raw',
    'tag_download_adverse_percentile','tag_upload_adverse_percentile','tag_latency_adverse_percentile','any_extreme',
    ...(scope.mode==='locations'?['observation_reliability','network_profile','adverse_anomaly','maximum_d_ratio','child_removal_warning']:
      ['pareto_concentration','distinct_parents','distinct_parents_low','distinct_parents_moderate','distinct_parents_higher','support_warning_lt10','low_share','parent_concentration_ratio','adverse_parents','missing_population_tiles'])]
  const prefix=scope.mode==='hotspots'?'median_':''
  const header=[...Object.keys(scope),'screening_result','id','district_ids','district_names','latitude','longitude',prefix+'download_mbps',prefix+'upload_mbps',prefix+'latency_ms','estimated_residents','tests','verification_reason',...evidence]
  const lines=rows.map(r=>[...Object.values(scope),categories[r.category].label,r.id,r.districts.join('|'),r.name,r.lat,r.lng,r.down,r.up,r.latency,r.population,r.tests,verification(r),
    ...evidence.map(k=>k==='observation_reliability'?r.confidence:r.raw[k])].map(cell).join(','))
  const url=URL.createObjectURL(new Blob([[header.join(','),...lines].join('\r\n')],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a')
  a.download='pakconnect-'+scope.mode+'-2025Q1.csv'
  a.href=url
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

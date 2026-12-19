import { useEffect, useState } from 'react'
import { records, type Hotspot } from './data'
import { members, support, type Catalogue } from './hotspotMap'
import { Notice, warnings } from './ui'

export const number = (v:number) => Math.round(v).toLocaleString('en-US')
export const residents = (v:number|null) => v === null ? 'Unavailable' : number(v)
const pct = (v:number) => (100*v).toFixed(1)+'%'
const tags = {
  tag_multi_metric:'Multi-metric underperformance', tag_single_extreme:'Single-metric extreme',
  tag_high_exposure:'High population exposure', tag_concentrated:'Spatially concentrated underperformance',
  tag_adverse_concentration:'Adverse anomaly concentration', tag_verify:'Measurement verification required',
}

export function useLoad<T>(load: () => Promise<T>) {
  const [result,setResult] = useState<T>()
  const [failed,setFailed] = useState(false)
  const [attempt,retry] = useState(0)
  useEffect(()=>{
    let active=true
    setFailed(false)
    setResult(undefined)
    load().then(value=>{if(active) setResult(value)}).catch(()=>{if(active) setFailed(true)})
    return ()=>{active=false}
  },[load,attempt])
  return {result, pending:failed ? <p className="status" role="alert">Data unavailable.
    <button onClick={()=>{setFailed(false);retry(attempt+1)}}>Try again</button></p> : <p role="status" className="status">Loading…</p>}
}

function Evidence({ h, primary }: { h:Hotspot; primary:boolean }) {
  const [load] = useState(()=>async()=>{
    if(primary) {
      const row=(await records('d_stability')).find(r=>r.hotspot_id===h.hotspot_id)
      if(!row) throw Error('Missing stability')
      return Object.entries(row).filter(([k])=>k!=='hotspot_id').map(([key,value])=>[key,pct(Number(value))])
    }
    const rows=(await records('e_support')).filter(r=>r.hotspot_id===h.hotspot_id)
    if(rows.length!==support(h)) throw Error('Incomplete membership')
    return rows.map(r=>[r.quadkey,pct(r.membership_probability)])
  })
  const {result,pending}=useLoad(load)
  if(!result) return pending
  return <>
    <p>{primary ? 'Best matching hotspot in each alternative, measured by shared tiles divided by all tiles in either hotspot (Jaccard). A uses fixed zoom 15, B uses adaptive centres and C uses measured footprints.'
      : 'Membership strength by location. Persistence describes how long the cluster survives as the density requirement changes.'}</p>
    <div className="evidence-list" tabIndex={0}>{result.map(([label,value])=><div key={label}>{label}<strong>{value}</strong></div>)}</div>
  </>
}

export function HotspotDetail({ h, membership, close }: {
  h: Hotspot; membership?:Awaited<ReturnType<typeof members>>; close:()=>void
}) {
  const [expanded,expand]=useState(false)
  const primary=h.hotspot_id.startsWith('D-')
  const medians=primary ? [h.median_parent_avg_d_mbps,h.median_parent_avg_u_mbps,h.median_parent_avg_lat_ms]
    : [h.parent_median_avg_d_mbps,h.parent_median_avg_u_mbps,h.parent_median_avg_lat_ms]
  const labels=Object.entries(tags).filter(([key])=>h[key]===true)
  const missing=membership?.tiles.filter(t=>t.population===null).length
  return <aside className="hot-detail" aria-label="Hotspot details">
    <header><h3>{h.hotspot_id}</h3><button onClick={close}>All hotspots</button></header>
    {membership && <p>{membership.districts.join(' · ')}</p>}
    {h.support_warning_lt10 && <Notice>{warnings.support}</Notice>}
    <h4>Contributing locations</h4>
    <p>{number(support(h))} locations across {number(h.original_measured_tiles)} measured tiles</p>
    <p>Low {h.distinct_parents_low} · Moderate {h.distinct_parents_moderate} · Higher {h.distinct_parents_higher}</p>
    <h4>Median performance</h4>
    {medians.map((v,i)=><div className="hot-value" key={i}>{['Download','Upload','Latency'][i]}
      <strong>{Number(v).toFixed(2)} {i===2?'ms':'Mbps'}</strong></div>)}
    <h4>Measured footprint</h4>
    <p>{residents(h.population)} estimated residents · {h.measured_area_km2.toFixed(2)} km²</p>
    {!!missing && <p>{missing === 1 ? 'One tile lacks a population estimate.' : missing+' tiles lack population estimates.'}</p>}
    <h4>Adverse anomalies</h4>
    <p>{h.adverse_parents} of {support(h)} locations ({h.adverse_pct.toFixed(1)}%)</p>
    {primary && <><h4>Investigation tags</h4>
      {labels.length ? <ul>{labels.map(([key,name])=><li key={key}>{name}</li>)}</ul> : <p>No confirmed tags</p>}</>}
    <details onToggle={e=>expand(e.currentTarget.open)}><summary>Technical evidence</summary>
      <p>Concentration ratios · locations {Number(h.parent_concentration_ratio).toFixed(2)} · tiles {Number(h.child_concentration_ratio).toFixed(2)}</p>
      <p>Anomaly percentile · median {h.median_anomaly_percentile.toFixed(1)} · maximum {h.max_anomaly_percentile.toFixed(1)}</p>
      {primary ? <><p>{String(h.core_children)} core tiles · {h.original_measured_tiles-Number(h.core_children)} border tiles</p>
        <p>{String(h.hdbscan_overlap_children)} of {h.original_measured_tiles} tiles also appear in Experiment E.</p>
        <h4>Membership stability</h4></>
      : <><p>Persistence {Number(h.persistence).toFixed(4)}</p>
        <p>Mean membership strength {pct(Number(h.mean_membership_probability))}</p></>}
      {expanded && <Evidence h={h} primary={primary} />}
      {primary && membership && <details><summary>Tile support</summary><div className="evidence-list" tabIndex={0}>
        {membership.tiles.map(t=><div key={t.source_quadkey}>{t.source_quadkey} · {t.parent_aware_status} · {t.parent_support} locations</div>)}
      </div></details>}
    </details>
  </aside>
}

export function Sensitivity({ method }: { method: Catalogue }) {
  const [load]=useState(()=>()=>records(method==='primary'?'D_sensitivity':'E_sensitivity'))
  const {result,pending}=useLoad(load)
  if(!result) return pending
  return <>
    <p>Each scenario compares its results to the saved {method} configuration. Overlap uses the Jaccard index, where 100% means identical sets.
      {method==='exploratory' && ' Settings list minimum cluster size, minimum samples and selection method.'}</p>
    <div className="comparison" tabIndex={0}><table>
      <thead><tr><th>Scenario</th><th>Hotspots</th><th>Tile overlap</th><th>Footprint overlap</th></tr></thead>
      <tbody>{result.map(r=><tr key={r.experiment}><th scope="row">{r.experiment}</th><td>{r.hotspots}</td>
        <td>{pct(r.child_membership_jaccard)}</td><td>{pct(r.footprint_jaccard)}</td></tr>)}</tbody>
    </table></div>
  </>
}

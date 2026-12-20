import { useState } from 'react'
import { adverseFields, fmt, labels, nearby, percent, type Flagged, type Observation } from './anomalies'
import { median, metrics, numeric, unit } from './metrics'
import { Notice, Section, warnings } from './ui'

export function ComparisonPanel({row,all,close}:{row:Flagged;all:Observation[];close:()=>void}) {
  const [local,setLocal]=useState(false)
  const e=row.evidence
  const neighbours=nearby(row,all)
  const reference=local ? neighbours : all
  return <aside className="anomaly-detail" aria-label="Location comparison">
    <header><h3>{row.name}</h3><button onClick={close}>Close</button></header>
    <strong>{labels[row.kind]} · {row.reliability} confidence</strong>
    <p>{row.lat.toFixed(4)}° N, {row.lng.toFixed(4)}° E</p>
    {e.child_removal_warning===true && <Notice>{warnings.removal}</Notice>}
    <label>Compare with<select value={local?'local':'national'} onChange={ev=>setLocal(ev.target.value==='local')}>
      <option value="national">Pakistan median</option><option value="local">Nearby median</option>
    </select></label>
    <p>{local ? fmt(neighbours.length)+' other analysed locations within 3 km' : fmt(all.length)+' analysed locations across Pakistan'}</p>
    {reference.length===0 ? <p>No nearby measurements to compare.</p> : <>
      <div className="compare-key"><span>Selected</span><span>Reference</span></div>
      {numeric.map(k=>{
        const mid=median(reference,k)!
        const max=Math.max(row[k],mid,1)
        const a=92*row[k]/max,b=92*mid/max
        return <div className="dumbbell" key={k}>
          <strong>{metrics[k]} ({unit(k)})</strong>
          <div className="dumb-track" aria-hidden>
            <i style={{left:Math.min(a,b)+'%',width:Math.abs(b-a)+'%'}}/>
            <b style={{left:b+'%'}}/><em style={{left:a+'%'}}/>
          </div>
          <span>{row[k].toFixed(2)} selected · {mid.toFixed(2)} reference</span>
        </div>
      })}
      <p>Each scale starts at zero. Lower latency means less delay.</p>
      {local && reference.length<10 && <p>Few nearby locations. Interpret the comparison cautiously.</p>}
    </>}
    <h4>Local performance check</h4>
    <p>{e.ifc_percentile===null ? 'Local comparison unavailable.' : e.ifc_contextual_adverse===true
      ? 'Also flagged as unusually poor in the local analysis.' : 'No unusually poor result flagged locally.'}</p>
    <p>{e.d_member_child_fraction>0 ? percent(e.d_member_child_fraction,1)+' of measured tiles in primary hotspots.' : 'Outside primary hotspots.'}</p>
    <details><summary>Technical evidence</summary>
      <p>Location ID {row.id}</p>
      <p>IF-A score {Number(e.ifa_anomaly_score).toFixed(4)} · percentile {e.ifa_percentile.toFixed(2)}</p>
      <p>IF-C percentile {e.ifc_percentile?.toFixed(2)??'Unavailable'} · direction {String(e.ifc_direction??'Unavailable')}</p>
      <p>Adverse percentiles</p>
      {numeric.map(k=><p key={k}>{metrics[k]} · {Number(e[adverseFields[k]]).toFixed(2)}</p>)}
      <p>Nearest primary tile centre · {distance(e.nearest_d_child_km)}</p>
      <p>Gap to primary measured footprint · {distance(e.nearest_d_measured_footprint_gap_km)}</p>
      {e.removal_below_threshold_count!=null && <p>Tile removals that dropped the score below the reporting threshold · {String(e.removal_below_threshold_count)}</p>}
      <p>The nearby median uses centre-to-centre distances and excludes this location. It is a descriptive comparison separate from the saved IF-C result.</p>
    </details>
  </aside>
}

function distance(value:unknown) {
  return typeof value==='number' ? value.toFixed(2)+' km' : 'Unavailable'
}

export function AnomalyTable({rows,select,selected}:{rows:Flagged[];select:(row:Flagged)=>void;selected?:Flagged}) {
  const [sort,order]=useState({column:0,sign:1})
  const [page,move]=useState(0)
  const [query,search]=useState('')
  const matches=rows.filter(r=>(r.name+' '+r.id).toLowerCase().includes(query.trim().toLowerCase()))
  const columns=['District','Performance','Download (Mbps)','Upload (Mbps)','Latency (ms)','Confidence','Primary hotspot']
  function value(r:Flagged) {
    return [r.name,labels[r.kind],r.down,r.up,r.latency,['Low','Moderate','Higher'].indexOf(r.reliability),Number(r.evidence.d_member_child_fraction>0)][sort.column]
  }
  matches.sort((a,b)=>{
    const x=value(a),y=value(b)
    return sort.sign*(typeof x==='number'?x-Number(y):x.localeCompare(String(y)))||a.id.localeCompare(b.id)
  })
  const start=page*15
  return <Section title="Explore unusual locations">
    <div className="hot-search"><label>District or location ID <input type="search" value={query} onChange={e=>{search(e.target.value);move(0)}}/></label>
      <span>{fmt(matches.length)} locations</span></div>
    <div className="comparison" tabIndex={0} role="region" aria-label="Unusual locations">
      <table><thead><tr>{columns.map((name,column)=><th key={name} aria-sort={sort.column!==column?undefined:sort.sign===1?'ascending':'descending'}>
        <button onClick={()=>{order({column,sign:sort.column===column?-sort.sign:1});move(0)}}>
          {name} {sort.column===column?sort.sign===1?'↑':'↓':'↕'}</button></th>)}</tr></thead>
        <tbody>{matches.slice(start,start+15).map(r=><tr key={r.id} className={r===selected?'chosen-region':''}>
          <th scope="row"><button onClick={()=>select(r)} aria-pressed={r===selected}>{r.name}<small>{r.id}</small></button></th>
          <td>{labels[r.kind]}</td><td>{r.down.toFixed(2)}</td><td>{r.up.toFixed(2)}</td><td>{r.latency.toFixed(2)}</td>
          <td>{r.reliability}</td><td>{r.evidence.d_member_child_fraction>0?'Inside':'Outside'}</td>
        </tr>)}</tbody></table>
    </div>
    {matches.length ? <div className="pager">
      <button disabled={!page} onClick={()=>move(page-1)}>Previous</button>
      {start+1}–{Math.min(start+15,matches.length)} of {matches.length}
      <button disabled={start+15>=matches.length} onClick={()=>move(page+1)}>Next</button>
    </div> : <p className="status">No matching locations.</p>}
  </Section>
}

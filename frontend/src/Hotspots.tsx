import { useCallback, useRef, useState } from 'react'
import { Grid2X2, MapPinned, Users, CircleAlert } from 'lucide-react'
import { records, type Hotspot } from './data'
import { members, support, type Catalogue } from './hotspotMap'
import { HotspotDetail, number, residents, Sensitivity } from './HotspotEvidence'
import {useLoad} from './useLoad'
import PakistanMap from './PakistanMap'
import { Section, Statistic } from './ui'
import { HotspotCharts } from './ViewerCharts'

const fields = ['Hotspot','Locations','Measured tiles','Est. residents','Area (km²)','Unusually poor performance']
const score = (h:Hotspot,column:number) => [0,support(h),h.original_measured_tiles,h.population,h.measured_area_km2,h.adverse_pct][column]

function Directory({rows,choose}: {rows:Hotspot[];choose:(id:string)=>void}) {
  const [query,search]=useState('')
  const [order,sort]=useState({column:1,sign:-1})
  const matches=rows.filter(h=>h.hotspot_id.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>{
      const x=score(a,order.column), y=score(b,order.column)
      const tie=a.hotspot_id.localeCompare(b.hotspot_id)
      if(x===null || y===null) return x===y ? tie : x===null ? 1 : -1
      return order.sign*(order.column ? x-y : tie) || tie
    })
  return <Section title="Compare hotspots">
    <div className="hot-search"><label>Find by ID <input type="search" value={query} placeholder={rows[0]?.hotspot_id}
      onChange={e=>search(e.target.value)} /></label><span role="status">{matches.length} of {rows.length}</span></div>
    <div className="comparison district-scroll" role="region" tabIndex={0} aria-label="Hotspot comparison">
      <table><thead><tr>{fields.map((label,column)=><th key={label} scope="col"
        aria-sort={column===order.column ? order.sign===1?'ascending':'descending':undefined}>
        <button onClick={()=>sort({column,sign:order.column===column?-order.sign:column?-1:1})}>
          {label} {order.column===column?order.sign===1?'↑':'↓':'↕'}</button></th>)}</tr></thead>
        <tbody>{matches.map(h=><tr key={h.hotspot_id}>
          <th scope="row"><button onClick={()=>choose(h.hotspot_id)}>{h.hotspot_id}</button></th>
          <td>{number(support(h))}{h.support_warning_lt10 && <small>Few locations</small>}</td>
          <td>{number(h.original_measured_tiles)}</td><td>{residents(h.population)}</td><td>{h.measured_area_km2.toFixed(2)}</td>
          <td>{h.adverse_parents} of {support(h)} ({h.adverse_pct.toFixed(1)}%)</td>
        </tr>)}</tbody></table>
      {!matches.length && <p className="status">No matching hotspot ID.</p>}
    </div>
  </Section>
}

function CatalogueView({method}: {method:Catalogue}) {
  const fetchRows=useCallback(()=>records(method),[method])
  const {result:rows,pending}=useLoad(fetchRows)
  const [id,select]=useState('')
  const [excludeLimited,setExcludeLimited]=useState(false)
  const h=rows?.find(row=>row.hotspot_id===id)
  const [sensitivity,showSensitivity]=useState(false)
  const map=useRef<HTMLDivElement>(null)
  const choose=useCallback((key:string)=>{
    select(key)
    map.current?.focus({preventScroll:true})
    map.current?.scrollIntoView({block:'start'})
  },[])
  const load=useCallback(async()=>h ? {id:h.hotspot_id,...await members(h)} : undefined,[h])
  const {result,pending:loading}=useLoad(load)
  const membership=result?.id===id ? result : undefined
  if(!rows) return pending
  const limited=rows.filter(row=>row.support_warning_lt10).length
  const known=rows.filter(row=>row.population!==null)
  const population=known.length ? known.reduce((s,row)=>s+row.population!,0) : null
  return <>
    <dl className="stats" aria-label={method+' hotspots'}>
      <Statistic label="Hotspots" value={number(rows.length)} icon={MapPinned}/>
      <Statistic label="Measured tiles" value={number(rows.reduce((s,r)=>s+r.original_measured_tiles,0))} icon={Grid2X2}/>
      <Statistic label="Estimated residents" value={residents(population)} icon={Users}/>
      <Statistic label="Based on few locations" value={number(limited)} icon={CircleAlert}/>
    </dl>
    <div ref={map} tabIndex={-1} className="hot-map">
      <Section title={h ? 'Measured footprint · '+id : 'Hotspots across Pakistan'}>
        {!h && <div className="profile-controls">
          <label><input type="checkbox" checked={excludeLimited} disabled={!limited}
            onChange={event=>setExcludeLimited(event.target.checked)} />Hide hotspots with fewer than 10 locations</label>
          <span role="status">{rows.length-(excludeLimited?limited:0)} of {rows.length} hotspots on map</span>
        </div>}
        <div className="hot-split">
          <div><PakistanMap scope="PAK" hotspots={{rows,choose,excludeLimited,selected:h,geometry:membership?.geometry}} resetScope={()=>choose('')} />
            {h && !membership && loading}</div>
          {h && <HotspotDetail key={id} h={h} membership={membership} close={()=>choose('')} />}
        </div>
      </Section>
    </div>
    <p className="hot-note">Totals include all hotspots in this view. Resident estimates cover measured areas with population data. They cannot tell us how many people experienced a problem.</p>
    <HotspotCharts rows={rows} selected={h} exclude={excludeLimited} />
    <Directory rows={rows} choose={choose}/>
    <details className="interpretation" onToggle={e=>showSensitivity(e.currentTarget.open)}>
      <summary>Detection method and sensitivity</summary>
      <p>{method==='primary'
        ? 'Parent-aware DBSCAN (Experiment D) requires at least five distinct lower-performing locations within 3 km of a core tile.'
        : 'HDBSCAN (Experiment E) detects clusters at varying densities using a minimum cluster size of 10 and a minimum samples setting of 3.'}</p>
      {sensitivity && <Sensitivity method={method} />}
    </details>
  </>
}

export default function Hotspots() {
  const [method,setMethod]=useState<Catalogue>('primary')
  return <div className="hotspots">
    <div role="group" className="layer-switch" aria-label="Detection method">
      <button aria-pressed={method==='primary'} onClick={()=>setMethod('primary')}>Primary hotspots</button>
      <button aria-pressed={method==='exploratory'} onClick={()=>setMethod('exploratory')}>Exploratory hotspots</button>
    </div>
    <p className="hot-intro">{method==='primary'
      ? 'These hotspots show where lower network performance appears at several nearby locations.'
      : 'This view looks for lower performance where measured locations are clustered closely or spread farther apart. Some areas overlap with primary hotspots, so the totals cannot be added together.'}</p>
    <CatalogueView method={method} key={method} />
  </div>
}

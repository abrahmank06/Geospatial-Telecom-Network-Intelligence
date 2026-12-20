import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './anomalies.css'
import { loadAnomalies, flagged, kinds, labels, palette, fmt, type Dataset, type Flagged, type Focus } from './anomalies'
import { AnomalyMap } from './AnomalyMap'
import { BoxPlots, Composition, Heatmap, Overlap } from './AnomalyCharts'
import { AnomalyTable, ComparisonPanel } from './AnomalyDetail'
import { Empty, Loading, Section } from './ui'

const Scatter=lazy(()=>import('./AnomalyScatter'))

function Dashboard({data}:{data:Dataset}) {
  const [region,setRegion]=useState('PAK')
  const [district,setDistrict]=useState('')
  const [focus,setFocus]=useState<Focus>('All')
  const [selected,pick]=useState<Flagged>()
  const mapArea=useRef<HTMLDivElement>(null)
  const filters=useRef<HTMLSelectElement>(null)
  const area=useMemo(()=>data.rows.filter(r=>(region==='PAK'||r.region===region)&&(!district||r.district===district)),[data,region,district])
  const unusual=useMemo(()=>area.filter(flagged),[area])
  const shown=useMemo(()=>unusual.filter(r=>focus==='All'||r.kind===focus),[unusual,focus])
  const comparison=useMemo(()=>area.filter(r=>r.kind==='Typical'||focus==='All'||r.kind===focus),[area,focus])
  const choose=useCallback((row:Flagged)=>{
    pick(row)
    mapArea.current?.focus({preventScroll:true})
    mapArea.current?.scrollIntoView({block:'start'})
  },[])
  function changeRegion(id:string){pick(undefined);setRegion(id);setDistrict('')}
  function changeDistrict(id:string){
    pick(undefined)
    setDistrict(id)
    if(id) setRegion(data.districts.find(d=>d.id===id)!.region)
  }
  const districts=data.districts.filter(d=>region==='PAK'||d.region===region)
  const place=district ? districts.find(d=>d.id===district)?.name : data.regions.find(r=>r.id===region)?.name
  const key=[region,district,focus].join('-')
  useEffect(()=>{
    function escape(e:KeyboardEvent){if(e.key==='Escape')pick(undefined)}
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  },[])
  return <div className="unusual">
    <div className="explorer-filters">
      <label>Region<select ref={filters} value={region} onChange={e=>changeRegion(e.target.value)}>
        {data.regions.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <label>District<select value={district} onChange={e=>changeDistrict(e.target.value)}>
        <option value="">All districts</option>
        {districts.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <button onClick={()=>{changeRegion('PAK');setFocus('All');pick(undefined)}}>Reset filters</button>
    </div>
    <div className="stats" role="group" aria-label="Performance type">
      {(['All',...kinds] as const).map(kind=><button className="stat" key={kind} aria-pressed={focus===kind}
        onClick={()=>{pick(undefined);setFocus(kind)}}>
        <span><i style={{background:kind==='All'?'#304db5':palette[kind]}}/>{kind==='All'?'All unusual locations':labels[kind]}</span>
        <strong>{fmt(kind==='All'?unusual.length:unusual.filter(r=>r.kind===kind).length)}</strong>
      </button>)}
    </div>
    <p className="filter-note" aria-live="polite">{place} · {fmt(area.length)} analysed locations. Select a card to filter the map and charts.
      Unusual results can be stronger, poorer or mixed. They do not establish a service outage.</p>
    {shown.length===0 ? <Empty>{area.length?'No unusual locations match these filters.':'No locations had enough measurements for analysis here.'}</Empty> : <>
      <div className="anomaly-map" ref={mapArea} tabIndex={-1}>
        <Section title={(focus==='All'?'Unusual locations':labels[focus])+' · '+place}>
          <div className="hot-split">
            <div><AnomalyMap key={key} region={region} district={district} focus={focus} rows={shown} selected={selected} select={choose} clearSelection={()=>pick(undefined)}/></div>
            {selected && <ComparisonPanel key={selected.id} row={selected} all={data.rows} close={()=>pick(undefined)}/>}
          </div>
        </Section>
      </div>
      <div className="scatter-grid">
        <Suspense fallback={<Loading/>}><Scatter rows={comparison} select={choose} selected={selected}/></Suspense>
        <Composition rows={shown} focus={focus}/>
      </div>
      <BoxPlots rows={comparison} focus={focus}/>
    </>}
    {!!area.length && <div className="anomaly-grid">
      <Heatmap rows={area} choose={id=>{changeDistrict(id);setFocus('All');filters.current?.focus({preventScroll:true});filters.current?.scrollIntoView({block:'start'})}}/>
      {!!shown.length && <Overlap rows={shown} focus={focus}/>}
    </div>}
    {!!shown.length && <AnomalyTable key={key} rows={shown} select={choose} selected={selected}/>}
    <details className="interpretation"><summary>How unusual performance is identified</summary>
      <p>Isolation Forest (IF-A) screened the national set of analysed locations for unusual combinations of download speed, upload speed and delay. The saved 5% screening flag and direction determine the categories. Changing filters preserves these national results.</p>
      <p>Typical locations are unflagged. Locations with too few measurements are excluded. The local comparison (IF-C) provides additional context where available. Each location counts once regardless of its size or number of tests.</p>
    </details>
  </div>
}

export default function Anomalies() {
  const [data,setData]=useState<Dataset>()
  const [failed,fail]=useState(false)
  const [attempt,retry]=useState(0)
  useEffect(()=>{
    let active=true
    loadAnomalies().then(value=>{if(active)setData(value)}).catch(()=>{if(active)fail(true)})
    return ()=>{active=false}
  },[attempt])
  if(failed) return <p className="status" role="alert">Unusual performance results could not be loaded.
    <button onClick={()=>{fail(false);retry(attempt+1)}}>Try again</button></p>
  return data?<Dashboard data={data}/>:<Loading/>
}

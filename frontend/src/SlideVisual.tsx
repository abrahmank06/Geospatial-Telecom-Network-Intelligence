import {useState} from 'react'
import {Activity,ChartScatter,Layers,MapPinned,RadioTower,ScanSearch,Users} from 'lucide-react'
import {Atlas,project} from './Atlas'
import type {DeckData} from './Presentation'
import {TileExample} from './MethodVisuals'
import {records} from './data'
import {fmt,loadReview,severityCutoff} from './investigation'
import {useLoad} from './useLoad'
import './methodology.css'

function Bars({rows,total}:{rows:[string,number,string][];total:number}){
  return <div className="slide-bars">{rows.map(([label,n,color])=><div key={label}>
    <b>{label}</b><span>{fmt(n)} · {(100*n/total).toFixed(1)}%</span>
    <div><i style={{width:100*n/total+'%',background:color}}/></div>
  </div>)}</div>
}
const primary=()=>records('primary')
function HotspotMap({data}:{data:DeckData}){
  const {result,pending}=useLoad(primary)
  if(!result)return pending
  return <><svg viewBox="0 0 620 420" role="img" aria-label="Primary hotspot centres in Pakistan">
    <path d={data.outline} fill="#3252a7" stroke="#99bcff" strokeWidth="1.4" fillRule="evenodd"/>
    {result.map(h=>{
      const [x,y]=project(h.centroid_lon-60,38-h.centroid_lat)
      return <circle key={h.hotspot_id} cx={x} cy={y} r="3.5" fill="#9af4e6" stroke="#102968" strokeWidth=".6"/>
    })}
  </svg><b>{fmt(result.length)} primary hotspots</b>
    <small>A core tile needs at least {data.info.support} distinct contributing areas within {data.info.radius} km. Dots show hotspot centres.</small></>
}
const evidence=()=>records('evidence')
function Unusual(){
  const {result,pending}=useLoad(evidence)
  if(!result)return pending
  const flagged=result.filter(r=>r.anomaly_flag)
  const count=(kind:string)=>flagged.filter(r=>r.anomaly_type===kind).length
  return <><b>{fmt(flagged.length)} unusual areas</b>
    <Bars total={flagged.length} rows={[[ 'Unusually poor',count('Adverse'),'#bd5039'],['Unusually strong',count('Favourable'),'#167b70'],['Mixed',count('Mixed'),'#7951b8']]}/>
    <small>Share of flagged areas. The review budget cannot tell us how often service failed.</small></>
}
const screen=()=>loadReview('hotspots')
function Candidates({last}:{last:boolean}){
  const {result,pending}=useLoad(screen)
  if(!result)return pending
  const candidates=result.rows.filter(r=>r.category==='candidate')
  if(last)return <><strong className="deck-number">{fmt(candidates.length)}</strong><b>primary hotspots shortlisted</b>
    <strong className="deck-number">{fmt(candidates.reduce((s,r)=>s+(r.population??0),0))}</strong><b>estimated residents in those footprints</b></>
  const ready=result.rows.filter(r=>r.category!=='verify'&&r.category!=='unknown')
  return <div className="deck-list">{[
    ['Primary hotspots',result.rows.length],
    ['Enough measurement support',ready.length],
    ['Severity ≥ '+severityCutoff+' / 100',ready.filter(r=>r.severity>=severityCutoff).length],
    ['Top quarter by population',candidates.length]
  ].map(([label,n])=><div key={label}><strong>{n}</strong>{label}</div>)}
  <small>Each step keeps the previous conditions. The population threshold is about {fmt(result.cutoff)} residents.</small></div>
}

function LayersView({data}:{data:DeckData}){
  const [step,set]=useState(2)
  return <><div className="stack"><svg viewBox="0 0 620 500" role="img" aria-label="Illustration of administrative, population and measurement layers">
    {['#849ad5','#118d89','#3559c0'].map((fill,i)=>i<=step&&<g key={i} transform={'translate(0 '+(210-i*100)+') scale(1 .68)'}>
      <path d={data.outline} fill={fill} stroke="white" strokeWidth="3"/>
      <text x="32" y="131" fill="#20325f" fontSize="21">{['Boundaries','Population','Tests'][i]}</text>
    </g>)}
  </svg></div>
    <div className="layer-switch">{['Boundaries','Add population','Add tests'].map((v,i)=><button key={v} aria-pressed={step===i} onClick={()=>set(i)}>{v}</button>)}</div>
    <small>Conceptual layers over Pakistan’s regional outlines.</small></>
}

export function SlideVisual({data,index}:{data:DeckData;index:number}){
  const {pak,info}=data
  switch(index){
    case 0:return <><Atlas outline={data.outline}/><small>Measured areas with illustrative towers and connections</small></>
    case 1:return <>{([['Estimated population',pak.eligible_population,pak.national_population],['Land area',pak.eligible_area,pak.boundary_area]] as const).map(([label,value,total])=>
      <div key={label} className="deck-percent"><b>{label}</b>{value!==null&&total?<><strong>{(value/total*100).toFixed(2)}%</strong><progress value={value} max={total} aria-label={label}/></>:'Unavailable'}</div>)}
      <small>Share of Pakistan represented by analysed footprints. Population uses known estimates only.</small></>
    case 2:return <div className="deck-list"><div><ChartScatter/>How do speed and delay vary?</div><div><RadioTower/>Where do poor results cluster?</div><div><ScanSearch/>Which areas warrant further investigation?</div></div>
    case 3:return <div className="deck-list"><div><Activity/><span><b>Ookla</b>{fmt(data.tests)} mobile speed tests</span></div><div><Users/><span><b>WorldPop</b>Estimated residents in 100 m cells</span></div><div><MapPinned/><span><b>geoBoundaries</b>Regional and district outlines</span></div></div>
    case 4:return <LayersView data={data}/>
    case 5:return <div className="method-page"><TileExample/></div>
    case 6:return <div className="deck-list">{info.confidence.map(r=><div key={r.level}><Layers/><span><b>{r.level}</b>{r.tests}+ tests and {r.devices}+ devices</span></div>)}<small>Device counts use an upper bound. A device can appear in more than one tile.</small></div>
    case 7:return <><b>{fmt(pak.eligible)} analysed areas</b><Bars total={pak.eligible} rows={[[ 'Lower performance',pak.lower,'#bd5039'],['Higher performance',pak.higher,'#167b70']]}/><small>Silhouette score {info.silhouette.toFixed(3)} · The groups are only partly separated.</small></>
    case 8:return <HotspotMap data={data}/>
    case 9:return <Unusual/>
    default:return <Candidates last={index===11}/>
  }
}

import {ArrowRight,ChartScatter,ScanSearch,RadioTower} from 'lucide-react'
import {Atlas,project} from './Atlas'
import type {DeckData} from './Presentation'
import {records} from './data'
import {fmt,loadReview} from './investigation'
import {useLoad} from './useLoad'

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
const screen=()=>loadReview('hotspots')
function Candidates(){
  const {result,pending}=useLoad(screen)
  if(!result)return pending
  const candidates=result.rows.filter(r=>r.category==='candidate')
  return <><strong className="deck-number">{fmt(candidates.length)}</strong><b>primary hotspots shortlisted</b>
    <strong className="deck-number">{fmt(candidates.reduce((s,r)=>s+(r.population??0),0))}</strong><b>estimated residents in those footprints</b>
    <small>Top 25% by population · about {fmt(result.cutoff)} residents or more</small></>
}

function Findings({data}:{data:DeckData}){
  const {result,pending}=useLoad(evidence)
  if(!result)return pending
  return <><HotspotMap data={data}/><p>{fmt(data.pak.lower)} lower-performing areas · {fmt(result.filter(r=>r.anomaly_flag).length)} unusual areas</p></>
}
const evidence=()=>records('evidence')

export function SlideVisual({data,index}:{data:DeckData;index:number}){
  switch(index){
    case 0:return <><Atlas outline={data.outline}/><small>Measured areas with illustrative towers and connections</small></>
    case 1:return <div className="deck-list"><div><ChartScatter/>How do speed and delay vary?</div><div><RadioTower/>Where do poor results cluster?</div><div><ScanSearch/>Which areas warrant further investigation?</div></div>
    case 2:return <div className="grouping">
      <div className="grouping-pair">
        <div><svg viewBox="0 0 160 160" aria-hidden="true">
          {Array.from({length:16},(_,i)=><rect key={i} x={i%4*40+2} y={Math.floor(i/4)*40+2} width="36" height="36" rx="4" fill="#a0bcf0"/>)}
        </svg><strong>{fmt(data.tiles)}</strong>Original tiles</div>
        <ArrowRight aria-hidden="true"/>
        <div><svg viewBox="0 0 160 160" role="img" aria-label="Example of 16 tiles grouped into six areas. Three well-tested tiles stay separate.">
          <path d="M2 2H78V38H38V158H2Z" fill="#8eb1eb"/>
          {[42,82,122].map(y=><rect key={y} x="42" y={y} width="36" height="36" rx="4" fill="#304db5"/>)}
          {[2,82].map(y=><rect key={y} x="82" y={y} width="76" height="76" rx="5" fill="#5481d6"/>)}
        </svg><strong>{fmt(data.pak.parents)}</strong>Adaptive units</div>
      </div>
      <div className="confidence-strip">{data.info.confidence.map(r=><div key={r.level}>
        <b>{r.level}</b>{r.tests}+ tests<br/>{r.devices}+ devices
      </div>)}</div>
      <small>Both minimums apply. Device counts are upper bounds.</small>
      <p>All <b>{fmt(data.tests)}</b> tests preserved</p>
      <p><b>{fmt(data.pak.eligible)}</b> units qualified at Low or above</p>
    </div>
    case 3:return <div className="deck-list"><div><ChartScatter/><span><b>K-Means</b>Group performance into {data.info.k} profiles</span></div><div><RadioTower/><span><b>Parent-aware DBSCAN</b>At least {data.info.support} distinct lower-performing areas within {data.info.radius} km</span></div><div><ScanSearch/><span><b>Isolation Forest</b>Review the most unusual 5% of areas</span></div></div>
    case 4:return <Findings data={data}/>
    default:return <Candidates/>
  }
}

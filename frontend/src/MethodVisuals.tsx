import {useCallback,useState} from 'react'
import {Link} from 'react-router-dom'
import {boundaries,records,type Overview} from './data'
import {fmt,loadReview,severityCutoff,type Mode} from './investigation'
import {useLoad} from './useLoad'
import {Section} from './ui'

const percent=(n:number)=> (100*n).toFixed(2)+'%'
function Donut({value,total,label}:{value:number|null;total:number|null;label:string}){
  if(value===null||!total)return <p>{label} unavailable</p>
  const share=value/total
  return <div className="method-ring">
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="43" fill="none" stroke="var(--color-porcelain)" strokeWidth="10"/>
      <circle cx="50" cy="50" r="43" fill="none" stroke="var(--color-accent)" strokeWidth="10"
        transform="rotate(-90 50 50)" pathLength="100" strokeDasharray={100*share+' 100'}/>
    </svg>
    <strong>{percent(share)}</strong>
    <b>{label}</b><small>{fmt(value)} of {fmt(total)}</small>
  </div>
}

export async function regionalShapes(){
  const {features}=await boundaries('regions')
  return features.map(f=>{
    const polygons=f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates
    const path=polygons.flat().map(ring=>'M'+ring.map(([lng,lat])=>{
      if(!Number.isFinite(lng)||!Number.isFinite(lat))throw Error('Invalid map point')
      return [(lng-60)*17,(38-lat)*20].map(n=>n.toFixed(2)).join(',')
    }).join('L')+'Z').join('')
    return {id:f.properties.shapeID,path}
  })
}
type Shapes=Awaited<ReturnType<typeof regionalShapes>>
export function NationalCoverage({rows,shapes}:{rows:Overview[];shapes:Shapes}){
  const [analysed,change]=useState(true)
  const [selected,select]=useState('')
  const [pak,...regions]=rows
  const area=(r:Overview)=>analysed?r.eligible_area:r.area
  const bands=['#e4ebfa','#c0d3f4','#8caee7','#506fcb','#233b94']
  const ranges=['<0.1%','0.1–<1%','1–<2%','2–<5%','5%+']
  function color(r:Overview){
    const p=area(r)/r.boundary_area
    return bands[[.001,.01,.02,.05].filter(v=>p>=v).length]
  }
  return <Section title="How much of Pakistan is represented?">
    <div className="layer-switch">{[false,true].map(v=><button key={String(v)} aria-pressed={v===analysed}
      onClick={()=>change(v)}>{v?'Analysed areas':'All measured areas'}</button>)}</div>
    <div className="method-coverage">
      <div>
        <div className="method-rings">
          <Donut label="Estimated residents" value={analysed?pak.eligible_population:pak.population} total={pak.national_population}/>
          <Donut label="Land area (km²)" value={area(pak)} total={pak.boundary_area}/>
        </div>
        <p>Testing clusters where people live. These percentages describe measured footprints. Mobile service availability and subscriber counts remain unknown.</p>
        <details><summary>How coverage is counted</summary>
          <p>Each measured tile contributes once. Resident estimates use the share of each population cell inside the footprint. The national total uses cell centres inside the district boundaries. {fmt(pak.missing_population)} measured tiles lack population estimates. Only known values contribute.</p>
        </details>
      </div>
      <div>
        <b>Share of each region’s land area</b>
        <div className="method-map">
          <svg viewBox="0 0 310 310" role="img" aria-label="Regional land shares listed alongside the map">
            {shapes.map(({id,path})=><path key={id} d={path} fillRule="evenodd" fill={color(regions.find(r=>r.id===id)!)}
              stroke={selected===id?'#18264e':'#8495bb'} strokeWidth={selected===id?2.5:0.6} opacity={!selected||selected===id?1:0.35}
              onClick={()=>select(selected===id?'':id)}/>)}
          </svg>
          <div>{regions.map(r=><button key={r.id} aria-pressed={selected===r.id} onClick={()=>select(selected===r.id?'':r.id)}>
            {r.name}<strong>{percent(area(r)/r.boundary_area)}</strong></button>)}</div>
        </div>
        <div className="method-key">{ranges.map((label,i)=><span key={label}><i style={{background:bands[i]}}/>{label}</span>)}</div>
        <small>Boundaries from geoBoundaries. Select a region to highlight it.</small>
      </div>
    </div>
  </Section>
}

async function tileExample(){
  const tiles=await records('children')
  const groups=new Map<string,typeof tiles>()
  for(const t of tiles){
    const prefix=t.source_quadkey.slice(0,14)
    if(!groups.has(prefix))groups.set(prefix,[])
    groups.get(prefix)!.push(t)
  }
  const example=[...groups.values()].find(group=>group.length===16&&new Set(group.map(t=>t.adaptive_key.length)).size===3)
  if(!example||new Set(example.map(t=>t.source_quadkey)).size!==16||example.some(t=>!/^([0-3]{16})$/.test(t.source_quadkey)
    ||!t.source_quadkey.startsWith(t.adaptive_key)||t.adaptive_key.length<14))throw Error('Missing tile example')
  return example
}

export function TileExample({compare=false}:{compare?:boolean}){
  const {result,pending}=useLoad(tileExample)
  if(!result)return pending
  const ids=[...new Set(result.map(t=>t.adaptive_key))].sort()
  const views=compare?['Zoom 16','Zoom 15','Adaptive']:['Zoom 16','Adaptive']
  return <div className="tile-example" style={{gridTemplateColumns:'repeat('+views.length+',minmax(0,1fr))'}}>
    {views.map(view=><div key={view}>
      <b>{view}</b>
      <div className="tile-map">
        {result.map(t=>{
          const a=Number(t.source_quadkey[14]),b=Number(t.source_quadkey[15])
          const group=view==='Adaptive'?ids.indexOf(t.adaptive_key)+1:a+1
          const zoom=view==='Adaptive'?t.adaptive_key.length:15
          return <span key={t.source_quadkey} className={view==='Zoom 16'?'':'level-'+zoom}
            style={{gridColumn:1+2*(a%2)+b%2,gridRow:1+2*Math.floor(a/2)+Math.floor(b/2)}}>{view==='Zoom 16'?t.tests:group}</span>
        })}
      </div>
      <small>{view==='Zoom 16'?'Tests per tile':(view==='Adaptive'?ids.length:4)+' areas'}</small>
    </div>)}
    <p>Each view contains the same {fmt(result.reduce((s,t)=>s+t.tests,0))} tests. Matching group numbers identify tiles in the same area.{compare&&' Dark blue preserves individual tiles. Medium and light blue show progressively larger groups. Grid '+result[0].source_quadkey.slice(0,14)+', north up.'}</p>
  </div>
}

function Branches({mode}:{mode:Mode}){
  const {result,pending}=useLoad(useCallback(()=>loadReview(mode),[mode]))
  if(!result)return pending
  const {rows,cutoff}=result
  const count=(key:string)=>rows.filter(r=>r.category===key).length
  const severe=count('targeted')+count('candidate')
  const steps=[
    ['Population estimate available?',rows.length-count('unknown'),'Population unknown',count('unknown')],
    [mode==='hotspots'?'At least 10 contributors and no verification flag?':'Moderate or Higher confidence and no verification flag?',rows.length-count('unknown')-count('verify'),'Further testing required',count('verify')],
    ['Severity at least '+severityCutoff+' out of 100?',severe,'Monitor performance',count('monitor')+count('routine')],
    ['Population in the top quarter (about '+fmt(cutoff)+' residents or more)?',count('candidate'),'Targeted improvements',count('targeted')]
  ] as const
  return <div className="method-tree" aria-live="polite">
    <b>{fmt(rows.length)} {mode==='locations'?'analysed areas':'hotspots'}</b>
    {steps.map(([question,yes,other,no])=><div key={question}>
      <div>{question}<strong>↓ Yes · {fmt(yes)}</strong></div>
      <span>No · {fmt(no)}<br/>{other}</span>
    </div>)}
    <b>{fmt(count('candidate'))} investment candidates</b>
    <Link to="/investigations">Explore opportunities →</Link>
  </div>
}

export function Screening(){
  const [mode,set]=useState<Mode>()
  return <Section title="How does an area reach the shortlist?">
    <p>Follow the national results through each decision. The two views overlap, so keep their counts separate.</p>
    <div className="layer-switch">{(['hotspots','locations'] as const).map(m=><button key={m} aria-pressed={mode===m}
      onClick={()=>set(m)}>{m==='hotspots'?'Trace primary hotspots':'Trace individual areas'}</button>)}</div>
    {mode?<Branches key={mode} mode={mode}/>:<p>Choose a view to load the decision tree.</p>}
    <details><summary>Severity, population and trade-offs</summary>
      <p>Flag a hotspot for verification if more than half its contributing areas have Low confidence. A hotspot with fewer than ten contributors also needs further testing.</p>
      <p>Severity averages national percentile ranks for slow download, slow upload and long delay. Ties share a midpoint rank. Both views use individual areas as the reference for severity. Population thresholds and investigation tags use separate national groups.</p>
      <p>Overlapping reasons help explain a result. Counting them does not establish priority. The optional trade-off rings highlight cases where no peer has both equal or greater severity and population with at least one higher value.</p>
    </details>
  </Section>
}

import {useState} from 'react'
import {Link} from 'react-router-dom'
import {Gauge,Users,MapPinned,Grid2X2,Layers,ClipboardCheck,ChartScatter,ScanSearch,RadioTower,Activity} from 'lucide-react'
import {manifest,methodology,overview} from './data'
import {fmt} from './investigation'
import {useLoad} from './useLoad'
import {Section,warnings} from './ui'
import {NationalCoverage,regionalShapes,Screening,TileExample} from './MethodVisuals'
import './methodology.css'

async function load(){
  const [release,info,rows,shapes]=await Promise.all([manifest(),methodology(),overview(),regionalShapes()])
  const [pak,...regions]=rows
  if(!regions.length||regions.length!==shapes.length||regions.some(r=>r.boundary_area<=0||!shapes.some(s=>s.id===r.id))
    ||pak.boundary_area<=0||pak.primary_count!==release.assets.primary.count)throw Error('Coverage unavailable')
  return {release,info,rows,shapes}
}
type Data=Awaited<ReturnType<typeof load>>
function Pipeline({data}:{data:Data}){
  const [current,select]=useState(0)
  const {release,rows:[pak]}=data
  const steps=[
    {icon:Grid2X2,title:'Measure',metric:fmt(release.assets.children.count)+' tiles',text:'Each tile contains mobile tests recorded in a small area. Download and upload describe data speeds. Latency measures the delay before a response.'},
    {icon:Layers,title:'Group tiles',metric:fmt(pak.parents)+' locations',text:'Keep local detail where testing is frequent. Combine nearby sparse tiles so that their tests can be considered together.'},
    {icon:ClipboardCheck,title:'Check confidence',metric:fmt(pak.eligible)+' analysed',text:fmt(pak.parents-pak.eligible)+' locations had too few tests or devices for a performance classification. They remain visible as measured locations.'},
    {icon:ChartScatter,title:'Compare',metric:'Profiles and patterns',text:'Compare speeds and delay across Pakistan. Look for nearby groups with lower performance and separately flag individual results that stand out.'},
    {icon:ScanSearch,title:'Investigate',metric:fmt(pak.primary_count)+' primary hotspots',text:'Review the reasons each location or hotspot stands out. Screen both groups separately for severe performance problems, population exposure and measurement support.'}
  ]
  return <Section title="From mobile tests to investment candidates">
    <div className="method-flow">{steps.map(({icon:Icon,title,metric},i)=><button key={title} aria-pressed={current===i} onClick={()=>select(i)}>
      <Icon size={22} aria-hidden/><b>{title}</b><span>{metric}</span></button>)}</div>
    <p className="step-caption" aria-live="polite">{steps[current].text}</p>
  </Section>
}
function Aggregation({info,rows:[pak]}:Data){
  const [example,show]=useState(false)
  return <div className="method-pair">
    <Section title="Why location sizes vary">
      <p>Start with small tiles. Keep those with Moderate or Higher confidence. Group the rest at the next size and check again. Combine the remaining tiles one last time.</p>
      <div className="zoom-strip">{[16,15,14].map((zoom,i)=><span key={zoom}><i style={{width:12*2**i,height:12*2**i}}/>Zoom {zoom}</span>)}</div>
      <p>Each test counts once. A larger group covers only the measured pieces left after smaller locations were kept.</p>
      <button className="method-action" aria-expanded={example} onClick={()=>show(!example)}>{example?'Hide tile example':'Compare original and grouped tiles'}</button>
      {example&&<TileExample/>}
    </Section>
    <Section title="What counts as enough evidence?">
      <p>A location earns the highest confidence level where it meets both minimums. Analysis starts at Low.</p>
      <table><thead><tr><th>Confidence</th><th>Tests</th><th>Devices*</th><th>Locations</th></tr></thead>
        <tbody>{info.confidence.map(r=><tr key={r.level}><th>{r.level}</th><td>{r.tests}+</td><td>{r.devices}+</td><td>{fmt(pak.reliability[r.level]??0)}</td></tr>)}</tbody>
      </table>
      <p>*Device counts use an upper bound. The same device may appear in more than one tile. Fewer observations make results more sensitive to individual tests.</p>
      <p><b>{fmt(pak.parents-pak.eligible)} locations</b> fall below Low and remain unclassified.</p>
    </Section>
  </div>
}
function Models({release,info,rows:[pak]}:Data){
  const methods=[
    {icon:ChartScatter,title:'Performance profiles',url:'/network-explorer',text:fmt(pak.lower)+' locations had relatively lower performance and '+fmt(pak.higher)+' had higher performance. Both groups describe the measured sample.',
      detail:'K-Means · '+info.k+' groups. Download and latency use log(1 + value). Upload stays on its original scale before all three features are standardized. The silhouette score of '+info.silhouette.toFixed(3)+' indicates substantial overlap. Group boundaries deserve caution.'},
    {icon:RadioTower,title:'Nearby hotspots',url:'/hotspots',text:fmt(pak.primary_count)+' primary hotspots group nearby lower-performing measurements. A second approach found '+fmt(release.assets.exploratory.count)+' groups by allowing density to vary. The two sets overlap.',
      detail:'Parent-aware DBSCAN requires support from '+info.support+' distinct locations within '+info.radius+' km for a core point. HDBSCAN uses a minimum cluster size of '+info.size+' and '+info.samples+' neighbours excluding the point itself. Both use great-circle distances. The shortlist uses only primary hotspots.'},
    {icon:Activity,title:'Unusual results',url:'/anomalies',text:'The most unusual 5% were set aside for review. These include strong, weak and mixed results. '+fmt(pak.adverse)+' locations were unusually poor.',
      detail:'Isolation Forest uses '+info.trees+' trees. The main screen uses speeds and delay. A separate check compares measurements at similar population densities. Missing density excludes a location from that check only. The 5% review budget cannot estimate the rate of service failures.'}
  ]
  return <div className="method-three">{methods.map(({icon:Icon,title,url,text,detail})=><section className="panel" key={title}>
    <Icon aria-hidden/><h2>{title}</h2><p>{text}</p><details><summary>Model details</summary><p>{detail}</p></details>
    <Link to={url}>Explore results →</Link>
  </section>)}</div>
}
export default function Methodology(){
  const {result,pending}=useLoad(load)
  if(!result)return pending
  const {info,release,rows,shapes}=result
  const sources=[
    {icon:Gauge,name:'Ookla',text:'Mobile speeds, delay, tests and devices'},
    {icon:Users,name:'WorldPop',text:'Estimated residents within measured areas'},
    {icon:MapPinned,name:'geoBoundaries',text:'Regional and district boundaries'}
  ]
  return <div className="method-page">
    <Pipeline data={result}/>
    <div className="method-three">{sources.map(({icon:Icon,name,text})=><div className="panel method-source" key={name}>
      <Icon aria-hidden/><div><b>{name}</b><p>{text}</p></div></div>)}</div>
    <NationalCoverage rows={rows} shapes={shapes}/>
    <Aggregation {...result}/>
    <Models {...result}/>
    <Screening/>
    <Section title="What the evidence can tell us">
      <p>Tests are unevenly distributed. Unmeasured areas have unknown performance. Investment candidates need local checks of capacity, demand and cost before funding decisions.</p>
      <details><summary>Small samples and geographic uncertainty</summary><p>{warnings.support} {warnings.removal} {warnings.overlap} The cause of an unusual result or a possible outage cannot be established from these measurements alone.</p></details>
      <details><summary>Sources and validation · {release.snapshot} · {release.validation}</summary>
        <ul>{info.sources.map(s=><li key={s}>{s}</li>)}</ul>
        <p>The initial audit recorded {info.passes} passes and {info.warnings} warnings. {warnings.boundaries} Public redistribution remains pending source permissions.</p>
      </details>
    </Section>
  </div>
}

import {useState} from 'react'
import {AnomalyComparison,HotspotComparison,ProfileComparison,SpatialComparison} from './Comparisons'
import comparisons from './modelComparisonData'
import {Link,useSearchParams} from 'react-router-dom'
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
  if(release.snapshot!==comparisons.snapshot||pak.eligible!==comparisons.qualifying[3]||pak.primary_count!==comparisons.hotspots[3].count
    ||!regions.length||regions.length!==shapes.length||regions.some(r=>r.boundary_area<=0||!shapes.some(s=>s.id===r.id))
    ||pak.boundary_area<=0||pak.primary_count!==release.assets.primary.count)throw Error('Coverage unavailable')
  return {release,info,rows,shapes}
}
type Data=Awaited<ReturnType<typeof load>>
function Pipeline({data}:{data:Data}){
  const [current,select]=useState(0)
  const {release,rows:[pak]}=data
  const steps=[
    {icon:Grid2X2,title:'Measure',metric:fmt(release.assets.children.count)+' tiles',text:'Each tile contains mobile tests recorded in a small area. Download and upload describe data speeds. Latency measures the delay before a response.'},
    {icon:Layers,title:'Group tiles',metric:fmt(pak.parents)+' areas',text:'Keep local detail where testing is frequent. Combine nearby sparse tiles so that their tests can be considered together.'},
    {icon:ClipboardCheck,title:'Check confidence',metric:fmt(pak.eligible)+' analysed',text:fmt(pak.parents-pak.eligible)+' areas had too few tests or devices for a performance classification. They remain visible as measured areas.'},
    {icon:ChartScatter,title:'Compare',metric:'Profiles and patterns',text:'Compare speeds and delay across Pakistan. Look for nearby groups with lower performance and separately flag individual results that stand out.'},
    {icon:ScanSearch,title:'Investigate',metric:fmt(pak.primary_count)+' primary hotspots',text:'Review the reasons each area or hotspot stands out. Screen both groups separately for severe performance problems, population exposure and measurement support.'}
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
    <Section title="Why area sizes vary">
      <p>Start with small tiles. Keep those with Moderate or Higher confidence. Group the rest at the next size and check again. Combine the remaining tiles one last time.</p>
      <div className="zoom-strip">{[16,15,14].map((zoom,i)=><span key={zoom}><i style={{width:12*2**i,height:12*2**i}}/>Zoom {zoom}</span>)}</div>
      <p>Each test counts once. A larger group covers only the measured pieces left after smaller areas were kept.</p>
      <button className="method-action" aria-expanded={example} onClick={()=>show(!example)}>{example?'Hide tile example':'Compare original and grouped tiles'}</button>
      {example&&<TileExample compare/>}
    </Section>
    <Section title="What counts as enough evidence?">
      <p>An area earns the highest confidence level where it meets both minimums. Analysis starts at Low.</p>
      <table><thead><tr><th>Confidence</th><th>Tests</th><th>Devices*</th><th>Areas</th></tr></thead>
        <tbody>{info.confidence.map(r=><tr key={r.level}><th>{r.level}</th><td>{r.tests}+</td><td>{r.devices}+</td><td>{fmt(pak.reliability[r.level]??0)}</td></tr>)}</tbody>
      </table>
      <p>*Device counts use an upper bound. The same device may appear in more than one tile. Fewer observations make results more sensitive to individual tests.</p>
      <p><b>{fmt(pak.parents-pak.eligible)} areas</b> fall below Low and remain unclassified.</p>
    </Section>
  </div>
}
function Models({data:{release,info,rows:[pak]},index}:{data:Data;index:number}){
  const methods=[
    {icon:ChartScatter,title:'Performance profiles',url:'/network-explorer',text:fmt(pak.lower)+' areas had relatively lower performance and '+fmt(pak.higher)+' had higher performance. Both groups describe the measured sample.',
      detail:'K-Means · '+info.k+' groups. Download and latency use log(1 + value). Upload stays on its original scale before all three features are standardized. The silhouette score of '+info.silhouette.toFixed(3)+' indicates substantial overlap. Group boundaries deserve caution.'},
    {icon:RadioTower,title:'Nearby hotspots',url:'/hotspots',text:fmt(pak.primary_count)+' primary hotspots group nearby lower-performing measurements. HDBSCAN found '+fmt(release.assets.exploratory.count)+' groups by allowing density to vary. The two sets overlap.',
      detail:'Parent-aware DBSCAN requires support from '+info.support+' distinct areas within '+info.radius+' km for a core point. HDBSCAN uses a minimum cluster size of '+info.size+' and '+info.samples+' neighbours excluding the point itself. Both use great-circle distances. The shortlist uses only primary hotspots.'},
    {icon:Activity,title:'Unusual results',url:'/anomalies',text:'The most unusual 5% were set aside for review. These include strong, weak and mixed results. '+fmt(pak.adverse)+' areas were unusually poor.',
      detail:'Isolation Forest uses '+info.trees+' trees. The main screen uses speeds and delay. A separate check compares measurements at similar population densities. Missing density excludes an area from that check only. The 5% review budget cannot estimate the rate of service failures.'}
  ]
  const {icon:Icon,title,url,text,detail}=methods[index]
  return <section className="panel model-choice">
    <Icon size={28} aria-hidden/><div><small>Selected method · {title}</small>
    <h2>{['K-Means with two profiles','Parent-aware DBSCAN','Performance-only Isolation Forest'][index]}</h2>
    <p>{[
      'Two groups gave the clearest separation by silhouette and a simple way to compare speeds and delay.',
      'A core tile needs support from at least '+info.support+' distinct lower-performing areas within '+info.radius+' km. This keeps the measured locations while limiting repeated evidence from one area.',
      'Using only download, upload and delay keeps the main alert focused on network performance. Population density provides a separate check.'
    ][index]} {text}</p>
    <details><summary>Model details</summary><p>{detail}</p></details></div>
    <Link to={url}>Explore results →</Link>
  </section>
}
const tabs=['Spatial grouping','K-Means','Hotspots','Anomalies','Limitations']
const keys=['spatial','profiles','hotspots','anomalies','limitations']
export default function Methodology(){
  const {result,pending}=useLoad(load)
  const [params,setParams]=useSearchParams()
  const tab=Math.max(0,keys.indexOf(params.get('tab')??''))
  if(!result)return pending
  const {info,release,rows,shapes}=result
  const sources=[
    {icon:Gauge,name:'Ookla',text:'Mobile speeds, delay, tests and devices'},
    {icon:Users,name:'WorldPop',text:'Estimated residents within measured areas'},
    {icon:MapPinned,name:'geoBoundaries',text:'Regional and district boundaries'}
  ]
  return <div className="method-page">
    <div className="layer-switch model-tabs" role="group" aria-label="Model selection topics">{tabs.map((name,i)=>
      <button key={name} aria-pressed={tab===i} onClick={()=>setParams({tab:keys[i]},{replace:true})}>{name}</button>)}</div>
    {tab===0&&<>
    <SpatialComparison/>
    <Aggregation {...result}/>
    <Pipeline data={result}/>
    <div className="method-three">{sources.map(({icon:Icon,name,text})=><div className="panel method-source" key={name}>
      <Icon aria-hidden/><div><b>{name}</b><p>{text}</p></div></div>)}</div>
    <NationalCoverage rows={rows} shapes={shapes}/>
    </>}
    {tab>0&&tab<4&&<Models key={tab} data={result} index={tab-1}/>}
    {tab===1&&<ProfileComparison/>}
    {tab===2&&<HotspotComparison shapes={shapes}/>}
    {tab===3&&<AnomalyComparison/>}
    {tab===4&&<>
    <Section title="Where the analysis needs caution">
      <div className="method-pair">{[
        ['Uneven testing','Crowdsourced tests favour places where people run them. Blank areas remain unknown.'],
        ['One quarter','January to March 2025 captures a period in time. It cannot show long-term trends.'],
        ['Measurement confidence','Device counts are upper bounds. The same device may contribute to multiple tiles.'],
        ['Population estimates','WorldPop cells can have missing values. Estimated residents within measured areas are not necessarily subscribers.'],
        ['Local variation','Averages within grouped tiles can hide individual streets with different performance.'],
        ['Model uncertainty','Profiles overlap. Hotspots depend on density rules and anomaly flags lack verified fault labels.']
      ].map(([name,body])=><div key={name}><b>{name}</b><p>{body}</p></div>)}</div>
    </Section>
    <Section title="What the evidence can tell us">
      <p>Tests are unevenly distributed. Unmeasured areas have unknown performance. Investment candidates need local checks of capacity, demand and cost before funding decisions.</p>
      <details><summary>Small samples and geographic uncertainty</summary><p>{warnings.support} {warnings.removal} {warnings.overlap} The cause of an unusual result or a possible outage cannot be established from these measurements alone.</p></details>
      <details><summary>Sources and validation · {release.snapshot} · {release.validation}</summary>
        <ul>{info.sources.map(s=><li key={s}>{s}</li>)}</ul>
        <p>The initial audit recorded {info.passes} passes and {info.warnings} warnings. {warnings.boundaries}</p>
      </details>
    </Section>
    <Screening/>
    </>}
  </div>
}

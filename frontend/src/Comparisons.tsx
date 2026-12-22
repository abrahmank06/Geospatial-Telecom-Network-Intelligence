import {useState} from 'react'
import {Section} from './ui'
import {fmt} from './investigation'
import type {regionalShapes} from './MethodVisuals'
import data from './modelComparisonData'

const methods = [
  ['Fixed zoom 15', 'Uses one centre per fixed area. A useful baseline, but the grid merges detail in busy places.', 'Baseline'],
  ['Adaptive centres', 'Gives each area one vote. Its centre can be far from some of its measured tiles.', 'Comparison'],
  ['Measured tiles', 'Follows the measured footprint. Several tiles can repeat the same area’s performance result.', 'Comparison'],
  ['Parent-aware DBSCAN', 'Uses measured tiles but counts distinct areas. A single search radius can miss dispersed groups.', 'Selected'],
  ['HDBSCAN', 'Adapts to varying density. Area centres can form long links across sparsely measured places.', 'Supporting']
]
const variants = [
  ['Performance only','Flags unusual speeds and delay directly. It can miss a result that is unusual only for its local setting.','Selected'],
  ['Performance + density','Adds population density as a feature. An unusual density can influence the flag even when performance is typical.','Comparison'],
  ['Density-adjusted','Compares performance with what is expected at similar densities. It needs a density estimate and depends on that reference.','Supporting']
]
function Decisions({rows}:{rows:string[][]}){
  return <table className="decision-table"><thead><tr><th>Approach</th><th>Strength and limitation</th><th>Role</th></tr></thead>
    <tbody>{rows.map(([name,reason,role])=><tr key={name} className={role==='Selected'?'selected':''}>
      <th scope="row">{name}</th><td>{reason}</td><td><b>{role}</b></td></tr>)}</tbody></table>
}

type Shapes=Awaited<ReturnType<typeof regionalShapes>>
function Footprint({id,shapes}:{id:number;shapes:Shapes}){
  const {count,cells,residents,noise,score}=data.hotspots[id]
  const dots=cells.map(c=>'M'+((Math.floor(c/1000)+.5)*1.7).toFixed(1)+' '+((c%1000+.5)*2)+'h.1').join('')
  return <figure className="comparison-map">
    <figcaption><b>{methods[id][0]}</b><strong>{count} hotspots</strong></figcaption>
    <svg viewBox="0 0 310 310" role="img" aria-label={methods[id][0]+' clustered tile distribution in Pakistan'}>
      {shapes.map(s=><path key={s.id} d={s.path} stroke="#97a8c6" fill="#fff" fillRule="evenodd"/>)}
      <path d={dots} stroke={id===3?'#304db5':'#117c76'} strokeWidth="2.6" strokeLinecap="round"/>
    </svg>
    <dl>{[['Estimated residents',fmt(residents)],['Unclustered tiles',noise.toFixed(1)+'%'],['Sampled DBCV',score.toFixed(3)]].map(([label,value])=>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </figure>
}

export function HotspotComparison({shapes}:{shapes:Shapes}){
  const [other,setOther]=useState(2)
  return <>
    <Section title="How does the hotspot map change?">
      <div className="comparison-picker"><label htmlFor="alternative">Compare parent-aware DBSCAN with</label>
        <select id="alternative" value={other} onChange={e=>setOther(Number(e.target.value))}>
          {methods.map(([name],i)=>i!==3&&<option key={name} value={i}>{name}</option>)}
        </select></div>
      <div className="method-pair" aria-live="polite"><Footprint id={3} shapes={shapes}/><Footprint id={other} shapes={shapes}/></div>
      <p>Each dot marks a 0.1° grid cell containing clustered tiles. A hotspot can span many dots. Residents are estimated inside measured footprints. The maps overlap.</p>
      <details><summary>How to read the comparison</summary>
        <p>Unclustered tiles are the share of each method’s candidate measured tiles outside hotspots. Fixed zoom 15 starts with a different lower-performance sample. DBCV estimates separation on a common sample of 1,800 tiles. Higher scores suggest clearer separation.</p>
        <p>Adaptive centres scored {data.hotspots[1].score.toFixed(3)}, above the selected method’s {data.hotspots[3].score.toFixed(3)}. We prioritised retaining the measured footprint and requiring support from distinct areas. These scores cannot verify network faults.</p>
      </details>
    </Section>
    <Section title="Why count distinct areas?">
      <div className="parent-demo"><div aria-hidden="true">{Array.from({length:16},(_,i)=><i key={i}/>)}</div>
        <p><b>16 tiles can share one performance result.</b> In this example all tiles come from one grouped area. Counting tiles could meet the five-point minimum. Counting distinct areas gives only one, so these tiles alone cannot start a hotspot.</p></div>
      <Decisions rows={methods}/>
      <small>First four approaches use DBSCAN. HDBSCAN provides a separate check for groups at varying densities.</small>
    </Section>
  </>
}

function Bars({rows,highlight,max}:{rows:[string,number,string][];highlight:number;max:number}){
  return <div className="compare-bars">{rows.map(([name,n,value],i)=><div key={name}>
    <span>{name}</span><div><i className={i===highlight?'chosen':''} style={{width:100*n/max+'%'}}/></div><b>{value}</b>
  </div>)}</div>
}

export function SpatialComparison(){
  return <Section title="How many areas met the minimum?">
    <div className="method-pair"><Bars rows={data.qualifying.map((n,i)=>[['Zoom 16','Zoom 15','Zoom 14','Adaptive'][i],n,fmt(n)])} max={Math.max(...data.qualifying)} highlight={3}/>
      <div><p>Zoom 16 keeps fine detail but leaves many tiles with too few tests. Zoom 15 combines four possible tiles. Zoom 14 can merge up to sixteen, including well-tested places.</p>
      <p>Adaptive grouping keeps well-supported places separate and combines sparse ones. The resulting areas vary in size. Counts at Low confidence or above measure the number of usable areas, not land coverage.</p></div></div>
  </Section>
}

export function ProfileComparison(){
  const [metric,choose]=useState(2)
  const values=data.scores.map(r=>r[metric])
  const max=Math.max(...values)
  return <>
    <div className="method-pair">
      <Section title="Why two groups?">
        <div className="layer-switch">{['Silhouette','Elbow curve','Davies–Bouldin'].map((name,i)=>{
          const field=[2,1,3][i]
          return <button key={name} aria-pressed={metric===field} onClick={()=>choose(field)}>{name}</button>
        })}</div>
        <svg className="score-curve" viewBox="0 0 480 175" role="img" aria-label={values.map((v,i)=>(i+2)+' groups '+v).join(', ')}>
          <path d="M28 138H452" stroke="#b1bdd5"/>
          <polyline points={values.map((n,i)=>(28+i*53)+','+(138-108*n/max)).join(' ')} fill="none" stroke="#809acc" strokeWidth="2.5"/>
          {values.map((n,i)=><g key={i} transform={'translate('+(28+53*i)+' 0)'} fill={i?'#435574':'#304db5'}>
            <text y={124-108*n/max}>{metric===1?fmt(Math.round(n)):n.toFixed(3)}</text>
            <circle cy={138-108*n/max} r={i?4:7}/><text y="162">{i+2}</text></g>)}
        </svg>
        <p>Number of groups · {metric===2?'Two groups had the highest silhouette score. The profiles still overlap substantially.':metric===1?'Inertia measures variation inside groups. It falls as groups are added, with smaller gains later.':'Lower is better. This measure favoured ten groups, so the scores do not all point to two.'}</p>
      </Section>
      <Section title="Median performance by profile">
        <table><thead><tr><th>Profile</th><th>Areas</th><th>Down<br/>Mbps</th><th>Up<br/>Mbps</th><th>Delay<br/>ms</th></tr></thead>
        <tbody>{data.profiles.map(([count,...metrics],i)=><tr key={i}><th>{i<2?'Adaptive':'Zoom 15'} · {i%2?'Higher':'Lower'}</th><td>{fmt(count)}</td>{metrics.map((v,j)=><td key={j}>{v.toFixed(2)}</td>)}</tr>)}</tbody></table>
        <p>Both resolutions show slower speeds and longer delays in the lower profile. Changing the grid changes which measurements are grouped together.</p>
      </Section>
    </div>
  </>
}

export function AnomalyComparison(){
  const [budget,choose]=useState(2)
  const [share,count,poor]=data.budgets[budget]
  return <>
    <div className="method-pair">
      <Section title="How many areas would we review?">
        <div className="layer-switch">{data.budgets.map(([v],i)=><button key={v} aria-pressed={budget===i} onClick={()=>choose(i)}>{v}%</button>)}</div>
        <p className="budget-result" aria-live="polite"><b>{fmt(count)}</b> flagged · {fmt(poor)} unusually poor</p>
        <p>{share===5?'We chose 5% as a middle ground between a short list and wider review.':'This is a sensitivity check. The dashboard still uses 5%.'} A flag can also indicate unusually strong or mixed performance.</p>
      </Section>
      <Section title="How often did the lists agree?">
        <Bars max={100} highlight={-1} rows={data.overlap.map((v,i)=>[['Raw vs density','Raw vs adjusted','Density vs adjusted'][i],v,v.toFixed(1)+'%'])}/>
        <p>Raw means performance only. At 5%, each bar shows the share flagged by both models among areas flagged by either. All three models used the same areas with complete data.</p>
      </Section>
    </div>
    <Section title="What changes when we include population density?"><Decisions rows={variants}/></Section>
  </>
}

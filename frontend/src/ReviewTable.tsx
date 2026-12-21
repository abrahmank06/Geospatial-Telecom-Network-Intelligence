import {useMemo,useState} from 'react'
import {fmt,has,verification,categories,type Screened,type Item,type Reason} from './investigation'
import {Section,warnings} from './ui'

type Props={rows:Screened[];hot:boolean;reasons:Reason[];ids:string[];toggle:(id:string)=>void}
const metrics={down:'Down (Mbps)',up:'Up (Mbps)',latency:'Delay (ms)',population:'Residents',tests:'Tests',severity:'Severity'}
const keys=Object.keys(metrics) as (keyof typeof metrics)[]
const display=(v:number|null,k:string)=>k==='population'||k==='tests'?fmt(v):v?.toFixed(2)
const flags=(r:Item,reasons:Reason[])=>reasons.filter(x=>has(r,x.key)).map(x=>x.label).join(' · ')||'None confirmed'
function confidence(r:Item,hot:boolean){
  return hot?[r.raw.distinct_parents_low,r.raw.distinct_parents_moderate,r.raw.distinct_parents_higher].join(' / '):r.confidence
}
export function Compare({rows,hot,ids,toggle,reasons}:Props){
  const chosen=ids.map(id=>rows.find(r=>r.id===id)!)
  return <Section title="Compare side by side">
    <p role="status">{ids.length} of 3 selected. {ids.length===3?'Remove a selection to add another.':'Choose dots, bubbles or results below.'}</p>
    {!!chosen.length&&<><div className="comparison" tabIndex={0} role="region" aria-label="Selected measurements"><table><thead><tr><th>Measure</th>{chosen.map(r=><th key={r.id}>
      <button onClick={()=>toggle(r.id)}>Remove {r.id} ×</button><br/>{r.name}</th>)}</tr></thead>
      <tbody><tr><th>Assessment</th>{chosen.map(r=><td key={r.id}>{categories[r.category].label}</td>)}</tr>{keys.map(k=>{
        const max=Math.max(...chosen.map(r=>r[k]??0))
        return <tr key={k}><th>{metrics[k]}</th>{chosen.map(r=><td key={r.id}>{display(r[k],k)}
          <i className="review-bar" style={{width:(max?100*(r[k]??0)/max:0)+'%'}}/></td>)}</tr>
      })}
      <tr><th>{hot?'Low / Moderate / Higher':'Confidence'}</th>{chosen.map(r=><td key={r.id}>{confidence(r,hot)}</td>)}</tr>
      {reasons.map(x=><tr key={x.key}><th>{x.label}</th>{chosen.map(r=><td key={r.id}>{r.raw[x.key]===null?'Unknown':has(r,x.key)?'Yes':'—'}</td>)}</tr>)}
      </tbody></table></div><p>Each bar uses the largest selected value in its row. {hot&&'Confidence counts use distinct contributing locations.'}</p>
      {chosen.map(r=><details key={r.id}><summary>Evidence for {r.id}</summary>
        {r.raw.child_removal_warning===true&&<p>{warnings.removal}</p>}
        {hot&&r.raw.support_warning_lt10===true&&<p>{warnings.support}</p>}
        <p>National ranks for investigation reasons, from 0 to 100. Higher means worse.</p>
        {['download','upload','latency'].map(k=><div key={k}>{k} · {Number(r.raw['tag_'+k+'_adverse_percentile']).toFixed(1)}</div>)}
        <p>Concentration ratio · {hot||r.raw.maximum_d_ratio!=null?Number(hot?r.raw.parent_concentration_ratio:r.raw.maximum_d_ratio).toFixed(2):'Unavailable'}</p>
        {verification(r)} {hot?<>Unusually poor results in {String(r.raw.adverse_parents)} of {String(r.raw.distinct_parents)} locations. Missing population for {String(r.raw.missing_population_tiles)} tiles.</>:String(r.raw.network_profile)}
        <p>Saved national trade-offs</p>
        {['mean','max','raw',...(hot?['concentration']:[])].map((k,i)=>{
          const value=r.raw['pareto_'+k]
          return <div key={k}>{['Mean severity','Worst measure','Separate speeds and delay','Separate measures with concentration'][i]} · {value===null?'Unknown':value?'Yes':'No'}</div>
        })}
      </details>)}</>}
  </Section>
}

export function Results({rows,hot,reasons,ids,toggle,save}:Props & {save:()=>void}){
  const columns={name:'District',id:'ID',...metrics}
  type Key=keyof typeof columns
  const [key,sort]=useState<Key>('name')
  const [asc,direction]=useState(true)
  const [page,go]=useState(0)
  const sorted=useMemo(()=>[...rows].sort((a,b)=>{
    const x=a[key],y=b[key]
    if(x===y)return a.id.localeCompare(b.id)
    if(x===null||y===null)return Number(x===null)-Number(y===null)
    return (asc?1:-1)*(typeof x==='number'?x-Number(y):x.localeCompare(String(y)))
  }),[rows,key,asc])
  const pages=Math.ceil(rows.length/12)
  return <Section title="Matching results">
    <div className="pager"><button onClick={save}>Download CSV ({fmt(rows.length)})</button></div>
    <div className="comparison" tabIndex={0} role="region" aria-label="Matching investment results"><table><thead><tr><th>Compare</th><th>Assessment</th>
      {(Object.keys(columns) as Key[]).map(k=><th key={k} aria-sort={key===k?asc?'ascending':'descending':'none'}>
        <button onClick={()=>{sort(k);direction(k===key?!asc:k==='name'||k==='id');go(0)}}>{columns[k]} {key===k?asc?'↑':'↓':'↕'}</button></th>)}
      <th>{hot?'Low / Moderate / Higher':'Confidence'}</th><th>Reasons</th></tr></thead>
      <tbody>{sorted.slice(page*12,page*12+12).map(r=><tr key={r.id}>
        <td><input type="checkbox" aria-label={'Compare '+r.id} checked={ids.includes(r.id)} disabled={ids.length===3&&!ids.includes(r.id)} onChange={()=>toggle(r.id)}/></td>
        <td>{categories[r.category].label}</td><td>{r.name}</td><td>{r.id}</td>{keys.map(k=><td key={k}>{display(r[k],k)}</td>)}
        <td>{confidence(r,hot)}</td><td>{flags(r,reasons)}{r.population===null&&' · Exposure unknown'}</td></tr>)}</tbody></table></div>
    <div className="pager"><button disabled={!page} onClick={()=>go(page-1)}>Previous</button>{page+1} / {pages}<button disabled={page+1===pages} onClick={()=>go(page+1)}>Next</button></div>
  </Section>
}

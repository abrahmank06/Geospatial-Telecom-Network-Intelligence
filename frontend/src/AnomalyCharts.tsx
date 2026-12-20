import { useState } from 'react'
import { ChartContainer, Section } from './ui'
import { fmt, percent, groups, kinds, labels, palette, type Observation, type Flagged, type Focus } from './anomalies'
import { metrics, numeric, quantile, sortedValues, unit } from './metrics'

type Props = {rows:Flagged[]; focus:Focus}
export function Composition({rows,focus}:Props) {
  let offset=0
  const segments=groups(focus).map(kind=>{
    const n=rows.filter(r=>r.kind===kind).length
    const start=offset
    offset+=n
    return {kind,n,start}
  })
  return <ChartContainer title="Types of unusual performance">
    <div className="anomaly-ring">
      <div className="donut">
        <svg viewBox="0 0 100 100" aria-hidden="true">{segments.map(({kind,n,start})=>n>0 &&
          <circle key={kind} cx="50" cy="50" r="41" pathLength="100" fill="none" strokeWidth="16"
            transform="rotate(-90 50 50)" stroke={palette[kind]} strokeDasharray={100*n/rows.length+' 100'} strokeDashoffset={-100*start/rows.length}/>)}</svg>
        <div><strong>{fmt(rows.length)}</strong>locations</div>
      </div>
      {segments.map(({kind,n})=><div className="composition-row" key={kind}>
        <i style={{background:palette[kind]}}/>{labels[kind]}<strong>{fmt(n)}</strong><span>{percent(n,rows.length)}</span>
      </div>)}
      <p className="chart-note">Mixed locations have an unusual combination of stronger and weaker measurements.</p>
    </div>
  </ChartContainer>
}

export function Overlap({rows,focus}:Props) {
  return <ChartContainer title="Overlap with primary hotspots">
    <div className="overlap">
      <div className="range-key"><span>Inside</span><span>Outside</span></div>
      {groups(focus).map(k=>{
        const list=rows.filter(r=>r.kind===k)
        const n=list.filter(r=>r.evidence.d_member_child_fraction>0).length
        return <div key={k}>
          <strong>{labels[k]}</strong>
          {list.length ? <>
            <div className="overlap-bar" aria-hidden><i style={{width:100*n/list.length+'%'}}/></div>
            <div className="overlap-values"><span>{fmt(n)} inside · {percent(n,list.length)}</span>
              <span>{fmt(list.length-n)} outside · {percent(list.length-n,list.length)}</span></div>
          </> : <p>No locations</p>}
        </div>
      })}
      <p className="chart-note">A location counts as inside if any of its measured tiles belongs to a primary hotspot. Hotspots were identified among lower-performing locations.</p>
    </div>
  </ChartContainer>
}

export function BoxPlots({rows,focus}:{rows:Observation[];focus:Focus}) {
  const sets=[...groups(focus),'Typical' as const].map(kind=>({kind,points:rows.filter(r=>r.kind===kind)}))
  return <Section title="Performance ranges">
    <div className="boxes">{numeric.map(key=>{
      const data=sets.map(s=>({...s, sorted:sortedValues(s.points,key)}))
      const stats=data.map(({sorted:a,kind})=>{
        if(!a.length) return null
        const [q1,mid,q3]=[.25,.5,.75].map(p=>quantile(a,p))
        const fence=1.5*(q3-q1)
        const lo=a.find(n=>n>=q1-fence)!
        const hi=a.filter(n=>n<=q3+fence).pop()!
        return {kind,q1,mid,q3,lo,hi,n:a.length,out:a.filter(n=>n<lo||n>hi)}
      })
      const max=Math.max(1,...stats.map(s=>s?.hi??0))
      const x=(n:number)=>Math.min(n/max,1)*100
      return <div key={key}><h3>{metrics[key]} ({unit(key)})</h3>
        {stats.map((s,i)=>s ? <div className="box-row" key={s.kind}>
          <div>{labels[s.kind]} · {fmt(s.n)}<strong>{s.mid.toFixed(2)}</strong></div>
          <div role="img" aria-label={'Lower whisker, first quartile, median, third quartile and upper whisker '+[s.lo,s.q1,s.mid,s.q3,s.hi].map(v=>v.toFixed(2)).join(', ')+'. '+s.out.length+' outliers.'}>
            <svg viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true">
              <path d={'M'+x(s.lo)+' 4v12M'+x(s.lo)+' 10H'+x(s.hi)+'M'+x(s.hi)+' 4v12'} stroke="#525e73" vectorEffect="non-scaling-stroke"/>
              <rect x={x(s.q1)} width={x(s.q3)-x(s.q1)} y="2" height="16" fill={palette[s.kind]}/>
              <path d={'M'+x(s.mid)+' 0v20'} stroke="#202638" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
            </svg>
          </div>
        </div> : <div className="box-row" key={i}>{labels[sets[i].kind]} · No locations</div>)}
        <div className="overlap-values"><span>0</span><span>{max.toFixed(2)} {unit(key)}</span></div>
        <details><summary>Ranges and outliers</summary>{stats.map(s=>s && <p key={s.kind}>{labels[s.kind]} · Middle half {s.q1.toFixed(2)}–{s.q3.toFixed(2)}. Whiskers {s.lo.toFixed(2)}–{s.hi.toFixed(2)}. Outside whiskers {fmt(s.out.length)}.</p>)}</details>
      </div>
    })}</div>
    <p className="chart-note">The box shows the middle half of measurements. The dark line and number show the median. Whiskers end at the furthest values within 1.5 box widths. Values beyond them are counted in the details. Typical means no unusual pattern was flagged.</p>
  </Section>
}

export function Heatmap({rows,choose}:{rows:Observation[];choose:(id:string)=>void}) {
  const [order,sort]=useState(0)
  const districts=new Map<string,Observation[]>()
  for(const r of rows){
    const bucket=districts.get(r.district)
    if(bucket) bucket.push(r)
    else districts.set(r.district,[r])
  }
  const data=Array.from(districts,([id,list])=>({id,name:list[0].name,n:list.length,
    counts:kinds.map(k=>list.filter(r=>r.kind===k).length)}))
    .sort((a,b)=>b.counts[order]/b.n-a.counts[order]/a.n || b.n-a.n || a.id.localeCompare(b.id))
  return <Section title="District heatmap">
    <p className="chart-note">Share of all analysed locations in each district. Darker cells mean a larger share. Select a heading to sort or a district to focus the map.</p>
    <div className="heat" role="region" aria-label="District percentages" tabIndex={0}>
      <table><thead><tr><th>District</th>{kinds.map((k,i)=><th key={k} aria-sort={order===i?'descending':undefined}>
        <button aria-label={labels[k]} onClick={()=>sort(i)}><span>{labels[k]}</span><span className="short-kind">{['Poor','Strong','Mixed'][i]}</span>{order===i?' ↓':''}</button></th>)}</tr></thead>
        <tbody>{data.map(d=><tr key={d.id}>
          <th scope="row"><button onClick={()=>choose(d.id)}>{d.name}</button><small>{fmt(d.n)} analysed{d.n<10?' · Small sample':''}</small></th>
          {d.counts.map((n,i)=>{
            const share=n/d.n
            const shade=share===0 ? 0 : share<.025 ? 1 : share<.05 ? 2 : share<.1 ? 3 : share<.2 ? 4 : 5
            return <td key={i} style={{background:['#f5f6fa','#e5edff','#c3d4fc','#94b4ee','#4968bd','#263e90'][shade],
              color:shade>3?'white':'#202638'}}>{percent(n,d.n)}<small>{fmt(n)} of {fmt(d.n)}</small></td>
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <p className="chart-note">All types shown for comparison. Districts with fewer than ten analysed locations are marked as small samples.</p>
  </Section>
}

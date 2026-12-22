import { useEffect, useRef, useState } from 'react'
import {useLoad} from './useLoad'
import { centroids, levels, type Overview } from './data'
import { ChartContainer } from './ui'
import { confidence, performanceScale } from './metrics'

type Category = { label: string; count: number | null; color?: string }

function Bars({ rows, total }: { rows: Category[]; total: number }) {
  const host = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const element = host.current!
    let active = true
    let dispose: (() => void) | undefined
    setFailed(false)
    import('./barRenderer').then(({ render }) => {
      if (active) dispose = render(element, rows, total)
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false; dispose?.() }
  }, [rows, total])
  return <>
    <div className="bar-plot" aria-hidden ref={host} />
    {failed && <p role="status">Chart unavailable. See the values listed here.</p>}
  </>
}

// The labels and values remain readable while the optional renderer loads.
export function Distribution({ title, rows, total, scope, note, controls }: {
  title: string; rows: Category[]; total: number; scope: string; note: string; controls?: React.ReactNode
}) {
  return <ChartContainer title={title}>
    {controls}
    <div className="distribution">
      {total === 0 || !rows.length ? <p role="status">No areas in this selection.</p> : <>
        <p>{total.toLocaleString('en-US')} {scope}</p>
        <div className="bar-list">
          <ul>{rows.map(({ label, count }) => <li key={label}>
            <span>{label}</span>
            {count === null ? <span>Unavailable</span> : <span>{count.toLocaleString('en-US')}
              <small>{(100 * count / total).toFixed(1)}%</small></span>}
          </li>)}</ul>
          <Bars rows={rows} total={total} />
        </div>
        <p>{note}</p>
      </>}
    </div>
  </ChartContainer>
}

function AreaDonut({rows,total}:{rows:{label:string;count:number;color:string}[];total:number}){
  return !total ? <p>No areas in this selection.</p> : <div className="donut-layout">
  <div className="donut">
    <svg viewBox="0 0 100 100" aria-hidden="true">
      {rows.map(({label,count,color},i) => {
        const start = rows.slice(0,i).reduce((sum,row) => sum + row.count, 0)
        return count > 0 && <circle key={label} cx="50" cy="50" r="41" pathLength="100"
          transform="rotate(-90 50 50)" fill="none" stroke={color} strokeWidth="16"
          strokeDasharray={100*count/total + ' 100'} strokeDashoffset={-100*start/total} />
      })}
    </svg>
    <div><strong>{total.toLocaleString('en-US')}</strong>areas</div>
  </div>
  <ul>{rows.map(({label,count,color}) => <li key={label}>
    <i aria-hidden style={{background:color}}/><span>{label}</span>
    <strong>{count.toLocaleString('en-US')}</strong><small>{(100*count/total).toFixed(1)}%</small>
  </li>)}</ul>
</div>
}

export function AdaptiveComposition({data}:{data:Overview}){
  const {result,pending}=useLoad(centroids)
  const rows=[16,15,14].map((zoom,i)=>({label:'Zoom '+zoom,count:0,color:confidence[3-i]}))
  if(result)for(const area of result){
    if(data.id!=='PAK'&&area.region!==data.id)continue
    const row=rows[16-area.id.length]
    if(row)row.count++
  }
  const matches=rows.reduce((sum,row)=>sum+row.count,0)===data.parents
  return <div className="adaptive-chart">
    <ChartContainer title="Adaptive units by zoom level">
      <div className="distribution" aria-live="polite">
        <p>Measured areas in {data.name}</p>
        {!result?pending:matches?<AreaDonut rows={rows} total={data.parents}/>:<p role="alert">Zoom counts unavailable.</p>}
        <p>Zoom 16 keeps individual tiles. Zoom 15 and 14 group the remaining tiles. Each unit counts once, regardless of its size.</p>
      </div>
    </ChartContainer>
  </div>
}

export function OverviewDistribution({ data }: { data: Overview }) {
  const [profiles, setProfiles] = useState(false)
  const total = profiles ? data.eligible : data.parents
  const rows = profiles ? [
    { label: 'Lower', count: data.lower, color: performanceScale[4] },
    { label: 'Higher', count: data.higher, color: performanceScale[0] },
  ] : levels.map((label,i) => ({ label, count: data.reliability[label] ?? 0, color: confidence[i] }))
  const scope = profiles ? 'Analysed' : 'Measured'
  return <div className="national-chart">
    <label><span className="sr-only">Area breakdown</span>
      <select value={profiles ? 'profile' : 'reliability'} onChange={e => setProfiles(e.target.value === 'profile')}>
        <option value="reliability">Measurement confidence</option>
        <option value="profile">Performance profile</option>
      </select>
    </label>
    <ChartContainer title="Area breakdown">
      <div className="distribution" aria-live="polite">
        <p>{scope} areas in {data.name}</p>
        <AreaDonut rows={rows} total={total}/>
        <p>{profiles ? 'Only areas with Low or higher measurement confidence have a performance profile.'
          : 'Confidence reflects how many tests and devices contributed. Very low means there is too little evidence to classify performance.'}</p>
      </div>
    </ChartContainer>
  </div>
}

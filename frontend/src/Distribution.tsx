import { useEffect, useRef, useState } from 'react'
import { levels, type Overview } from './data'
import { ChartContainer } from './ui'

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
export function Distribution({ title, rows, total, scope, note }: {
  title: string; rows: Category[]; total: number; scope: string; note: string
}) {
  return <ChartContainer title={title}>
    <div className="distribution">
      {total === 0 || !rows.length ? <p role="status">No locations in this selection.</p> : <>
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

export function OverviewDistribution({ data }: { data: Overview }) {
  const [profiles, setProfiles] = useState(false)
  return <div className="national-chart">
    <label><span className="sr-only">Location breakdown</span>
      <select value={profiles ? 'profile' : 'reliability'} onChange={e => setProfiles(e.target.value === 'profile')}>
        <option value="reliability">Measurement reliability</option>
        <option value="profile">Performance profile</option>
      </select>
    </label>
    {profiles ? <Distribution title="Location breakdown" total={data.eligible} scope={'analysed locations in ' + data.name}
      rows={[{ label: 'Lower', count: data.lower, color: '#bd5b43' }, { label: 'Higher', count: data.higher, color: '#328579' }]}
      note="Only locations with Low or better reliability have a performance profile." />
    : <Distribution title="Location breakdown" total={data.parents} scope={'measured locations in ' + data.name}
      rows={levels.map(label => ({ label, count: data.reliability[label] ?? 0,
        color: label === 'Very low' ? '#8995a8' : undefined }))}
      note="Locations with Very low reliability have measurements but too little evidence for a performance profile." />}
  </div>
}

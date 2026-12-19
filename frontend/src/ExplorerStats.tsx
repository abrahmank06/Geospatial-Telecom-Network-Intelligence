import { useState } from 'react'
import { levels } from './data'
import { Distribution } from './Distribution'
import type { Place } from './footprints'
import { confidence, median, metrics, numeric, performanceScale, quantile, sortedValues, unit, type Metric, type Numeric } from './metrics'
import { Section } from './ui'

const format = (n: number) => n.toLocaleString('en-US')
export const display = (value: number | null) => value === null ? 'Unavailable' : value.toFixed(2)

export function Histogram({ rows, metric, select }: { rows: Place[]; metric: Metric; select: (key: Numeric) => void }) {
  const tabs = <div className="distribution-tabs" role="group" aria-label="Distribution metric">
    {numeric.map(key => <button key={key} aria-pressed={metric === key}
      onClick={() => select(key)}>{metrics[key]}</button>)}
  </div>
  if (metric === 'profile' || metric === 'reliability') {
    const reliability = metric === 'reliability'
    const groups = reliability ? [...levels] : ['Higher', 'Lower', 'Insufficient']
    const palette = reliability ? confidence : [performanceScale[0], performanceScale[4], confidence[0]]
    return <Distribution controls={tabs} title={metrics[metric] + ' breakdown'} rows={groups.map((label,i) => ({
      label, color: palette[i], count: rows.filter(row => reliability ? row.reliability === label : row.profile === label.toLowerCase()).length,
    }))} total={rows.length} scope="selected locations" note={reliability
      ? 'Very low reliability falls below the modelling threshold.' : 'Percentages include all selected locations, including any without a profile.'} />
  }
  const values = sortedValues(rows,metric)
  const mid = quantile(values,0.5)
  const max = values[values.length-1]
  const bins = 12
  // Keep the tail visible in the exact counts without letting extreme observations compress the plot.
  const step = Math.max(1, Math.ceil(quantile(values,0.95) / (bins - 1)))
  const counts = Array<number>(bins).fill(0)
  for (const v of values) counts[Math.min(bins-1, Math.floor(v / step))]++
  const peak = Math.max(...counts)
  const ranges = counts.map((_,i) => i === bins-1 ? i*step + '+' : i*step + ' to <' + (i+1)*step)
  return <Section title={metrics[metric] + ' distribution'}>
    {tabs}
    <div className="histogram">
      <p>{format(rows.length)} locations · Median <strong>{display(mid)} {unit(metric)}</strong></p>
      <svg viewBox="0 0 360 183" aria-hidden="true">
        {(peak > 1 ? [0,Math.floor(peak/2)/peak,1] : [0,1]).map(p => <g key={p}>
          <path d={'M39 ' + (146-p*124) + 'h312'} stroke="#d1d5df" />
          <text x="34" y={150-p*124} textAnchor="end">{format(Math.round(p*peak))}</text>
        </g>)}
        {counts.map((n,i) => <g key={i}>
          <rect x={40+i*26} y={146-124*n/peak} width="24" height={124*n/peak} rx="2" fill="#7f9db4">
            <title>{ranges[i]} {unit(metric)} · {format(n)} locations</title></rect>
          {(i%3===0 || i===11) && <text x={39+i*26} y="164" textAnchor="middle">{i*step}{i===11 ? '+' : ''}</text>}
        </g>)}
        <path d={'M' + (39+26*mid/step) + ' 12v134'} stroke="#304db5" strokeWidth="2" strokeDasharray="4 2" />
      </svg>
      <p>Dashed line shows the median. The last bar includes all values from {11*step} {unit(metric)} upwards.</p>
      <details><summary>View counts by range</summary>
        <p>Range {display(values[0])}–{display(max)} {unit(metric)}</p>
        <ul>{ranges.map((label,i) => <li key={i}>{label} {unit(metric)} · {format(counts[i])} locations</li>)}</ul>
      </details>
    </div>
  </Section>
}

type Props = { rows: Place[]; names: Map<string,string> }
export function Districts({ rows, names, choose }: Props & { choose: (id:string) => void }) {
  const [order, sort] = useState({ key: 'count', sign: -1 })
  const groups = new Map<string,Place[]>()
  for (const row of rows) {
    const group = groups.get(row.district)
    if (group) group.push(row)
    else groups.set(row.district,[row])
  }
  const districts = Array.from(groups, ([id,group]) => ({
    id, name: names.get(id) ?? id, count: group.length, down: median(group,'down')!,
    up: median(group,'up')!, latency: median(group,'latency')!,
  }))
  const key = order.key as 'count' | Numeric | 'name'
  districts.sort((a,b) => order.sign * (key === 'name' ? a.name.localeCompare(b.name) : a[key]-b[key]) || a.id.localeCompare(b.id))
  return <Section title="District comparison">
    <p className="comparison-note">Median measurements by district. A small sample means fewer than 10 selected locations. Select a district to focus the map.
      <span className="scroll-note">Scroll sideways to compare all metrics.</span></p>
    <div role="region" tabIndex={0} className="comparison district-scroll" aria-label="District medians">
      <table><thead><tr>{Object.entries({name:'District',count:'Locations',down:'Download (Mbps)',up:'Upload (Mbps)',latency:'Latency (ms)'}).map(([k,label]) =>
        <th key={k} scope="col" aria-sort={key !== k ? undefined : order.sign === 1 ? 'ascending':'descending'}>
          <button onClick={() => sort({key:k,sign:key===k ? -order.sign : k==='name' ? 1 : -1})}>
            {label} {key===k ? order.sign===1 ? '↑' : '↓' : '↕'}</button></th>)}</tr></thead>
        <tbody>{districts.map(d => <tr key={d.id}>
          <th scope="row"><button onClick={() => choose(d.id)}>{d.name}</button></th>
          <td>{format(d.count)}{d.count < 10 && <small>Small sample</small>}</td>
          <td>{display(d.down)}</td><td>{display(d.up)}</td><td>{display(d.latency)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </Section>
}

function Measurements({ rows, names }: Props) {
  const [page, setPage] = useState(0)
  const start = page*20
  return <>
    <div className="pager"><button disabled={!page} onClick={() => setPage(page-1)}>Previous</button>
      {format(start+1)}–{format(Math.min(start+20,rows.length))} of {format(rows.length)}
      <button disabled={start+20>=rows.length} onClick={() => setPage(page+1)}>Next</button></div>
    <div className="comparison" tabIndex={0} role="region" aria-label="Individual measurements">
      <table><thead><tr>{['Location ID','District','Download (Mbps)','Upload (Mbps)','Latency (ms)','Confidence'].map(label =>
        <th key={label}>{label}</th>)}</tr></thead><tbody>{rows.slice(start,start+20).map(r => <tr key={r.id}>
          <th scope="row">{r.id}</th><td>{names.get(r.district)}</td><td>{display(r.down)}</td><td>{display(r.up)}</td>
          <td>{display(r.latency)}</td><td>{r.reliability}</td></tr>)}</tbody></table>
    </div>
  </>
}
export function Individual(props: Props) {
  const [open,setOpen] = useState(false)
  return <details className="panel individual" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Explore individual measurements</summary>{open && <Measurements {...props} />}
  </details>
}

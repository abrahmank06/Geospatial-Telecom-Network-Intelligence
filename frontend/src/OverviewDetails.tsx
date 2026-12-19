import { useState } from 'react'
import type { Overview } from './data'
import { Section } from './ui'

const number = (value: number) => Math.round(value).toLocaleString('en-US')
export const lowerShare = (row: Overview) => row.eligible ? (100 * row.lower / row.eligible).toFixed(1) + '%' : 'Unavailable'

function Measure({ title, values, total, unit }: {
  title: string; values: (number | null)[]; total: number | null; unit: string
}) {
  return <div className="measure">
    <h3>{title}{total ? <span>of {number(total)} {unit}</span> : null}</h3>
    {values.map((value, i) => <div key={i}>
      <span>{i ? 'Analysed' : 'Measured'}</span>
      <strong>{value === null ? 'Unavailable' : number(value) + ' ' + unit}</strong>
      {total && value !== null ? <>
        <span>{(100 * value / total).toFixed(2)}%</span>
        <progress aria-label={title + (i ? ' analysed' : ' measured')} value={value} max={total} />
      </> : null}
    </div>)}
  </div>
}

export function Coverage({ data }: { data: Overview }) {
  return <Section title="Measurement coverage">
    <div className="coverage">
      <Measure title="Estimated population" values={[data.population, data.eligible_population]}
        total={data.national_population} unit="residents" />
      <Measure title="Land area" values={[data.area, data.eligible_area]} total={data.boundary_area} unit="km²" />
      <p>{data.id === 'PAK' ? 'Resident estimates use the measured share of each population grid cell. The national total uses cell centres.'
        : 'Regional population totals are unavailable, so resident counts are shown without percentages.'}
        {' '}Tiles without population estimates: {number(data.missing_population)}.</p>
    </div>
  </Section>
}

const columns = ['Region', 'Analysed locations', 'Lower performance', 'Primary hotspots', 'Unusually poor performance']
export function Comparison({ regions, selected, choose }: {
  regions: Overview[]; selected: string; choose: (id: string) => void
}) {
  const [sort, setSort] = useState({ column: 0, direction: 1 })
  const score = (r: Overview) => [0, r.eligible, r.eligible ? r.lower / r.eligible : -1, r.primary_count, r.adverse][sort.column]
  const ordered = [...regions].sort((a,b) => sort.direction * (sort.column
    ? score(a) - score(b) : a.name.localeCompare(b.name)) || a.id.localeCompare(b.id))
  return <Section title="Regional comparison">
    <div className="comparison" tabIndex={0} role="region" aria-label="Regional statistics">
      <table>
        <caption className="sr-only">Choose a region to update the overview. Select a column to sort.</caption>
        <thead><tr>{columns.map((name, column) => <th key={name} scope="col"
          aria-sort={sort.column !== column ? undefined : sort.direction === 1 ? 'ascending' : 'descending'}>
          <button onClick={() => setSort({ column, direction: sort.column === column ? -sort.direction : column ? -1 : 1 })}>
            {name} {sort.column === column ? sort.direction === 1 ? '↑' : '↓' : '↕'}
          </button></th>)}</tr></thead>
        <tbody>{ordered.map(row => <tr key={row.id} className={selected === row.id ? 'chosen-region' : ''}>
          <th scope="row"><button aria-pressed={selected === row.id} onClick={() => choose(row.id)}>{row.name}</button></th>
          <td>{number(row.eligible)}</td><td>{lowerShare(row)}</td><td>{row.primary_count}</td><td>{row.adverse}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="comparison-note">Select a region to explore it above. A hotspot crossing a regional border counts once in each region it touches and once nationally.</p>
  </Section>
}

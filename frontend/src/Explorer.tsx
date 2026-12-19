import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Grid2X2, Timer } from 'lucide-react'
import { centroids, districtNames, overview } from './data'
import { Empty, Statistic } from './ui'
import { median, metrics, nationalScales, numeric, rank, unit, type Metric } from './metrics'
import PakistanMap from './PakistanMap'
import { PerformanceRanges } from './ViewerCharts'
import { Districts, Histogram, Individual, display } from './ExplorerStats'

async function load() {
  const [all, names, regions] = await Promise.all([centroids(), districtNames(), overview()])
  const districts = new Map(all.map(row => [row.district, row.region]))
  return { all, names, regions, districts, scales: nationalScales(all) }
}

function Filters({ data }: { data: Awaited<ReturnType<typeof load>> }) {
  const { all, names, regions, districts, scales } = data
  const [scope, region] = useState('PAK')
  const [district, focus] = useState('')
  const [minimum, threshold] = useState(1)
  const [metric, select] = useState<Metric>('down')
  const picker = useRef<HTMLSelectElement>(null)
  const national = useMemo(() => all.filter(r => rank(r) >= minimum), [all,minimum])
  const rows = useMemo(() => national.filter(r => (scope === 'PAK' || r.region === scope)
    && (!district || r.district === district)), [national,scope,district])
  const options = [...names].filter(([id]) => scope==='PAK' || districts.get(id) === scope)
    .sort((a,b) => a[1].localeCompare(b[1]))
  function reset() { region('PAK'); focus(''); threshold(1); select('down') }
  function choose(id:string) {
    focus(id)
    if (id) region(districts.get(id)!)
  }
  const selection = [scope,district,minimum].join('-')
  const scopeName = district ? names.get(district) : regions.find(r => r.id === scope)?.name
  return <div className="explorer">
    <div className="explorer-filters">
      <label>Region<select value={scope} onChange={e => { region(e.target.value); focus('') }}>
        {regions.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <label>District<select ref={picker} value={district} onChange={e => choose(e.target.value)}>
        <option value="">All districts</option>
        {options.map(([id,name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <label>Measurement confidence<select value={minimum} onChange={e => threshold(Number(e.target.value))}>
        {['All measured','Low or above','Moderate or above','Higher'].map((name,i) =>
          <option key={name} value={i}>{name}</option>)}</select></label>
      <button onClick={reset}>Reset filters</button>
    </div>
    <dl className="stats" aria-live="polite">
      {numeric.map((k,i) => <Statistic key={k} label={'Median ' + metrics[k].toLowerCase() + ' (' + unit(k) + ')'}
        icon={[ArrowDown, ArrowUp, Timer][i]} value={display(median(rows,k))} />)}
      <Statistic label="Locations" value={rows.length.toLocaleString('en-US')} icon={Grid2X2} />
    </dl>
    {!rows.length ? <Empty>No matching locations. Try a lower confidence setting or a wider area.</Empty> : <>
      <section className="panel">
        <h2>{scopeName}</h2>
        <div role="group" aria-label="Map layer" className="layer-switch">
          {([...numeric, 'profile'] as const).map(k => <button key={k} aria-pressed={metric===k}
            onClick={() => select(k)}>{metrics[k]}</button>)}
        </div>
        <PakistanMap key={selection} scope={scope} resetScope={reset} explorer={{ rows, district, scales, metric }} />
      </section>
      <details className="interpretation"><summary>How to read the map</summary>
        <p>The four cutoffs are the 20th, 40th, 60th and 80th percentiles of the {regions[0].eligible.toLocaleString('en-US')} analysed locations across Pakistan.
          They stay fixed when you filter. Labels are rounded. Values at a cutoff enter the next band. Higher latency means more delay.</p>
        <p>Each location counts once. Groups change with zoom. Filters set the summary and distribution. Locations are assigned to their dominant district.
          Confidence reflects the number of tests and devices. Locations with very low confidence have measurements but no performance profile. Blank areas have no visible measurements.</p>
      </details>
      <PerformanceRanges rows={rows} national={national} area={scopeName ?? 'Selected area'} local={scope!=='PAK'} />
      <div className="explorer-analysis">
        <div className="explorer-plot"><Histogram rows={rows} metric={metric} select={select} /></div>
        <Districts rows={rows} names={names} choose={id => {
          choose(id)
          picker.current?.focus({preventScroll:true})
          picker.current?.scrollIntoView({block:'start'})
        }} />
      </div>
      <Individual key={selection} rows={rows} names={names} />
    </>}
  </div>
}

export default function Explorer() {
  const [data,setData] = useState<Awaited<ReturnType<typeof load>>>()
  const [failed,fail] = useState(false)
  const [attempt,retry] = useState(0)
  useEffect(() => {
    let active = true
    load().then(result => { if (active) setData(result) }).catch(() => { if (active) fail(true) })
    return () => { active = false }
  },[attempt])
  if (failed) return <p role="alert" className="status">Could not load measurements.
    <button onClick={() => { fail(false); retry(attempt+1) }}>Try again</button></p>
  return data ? <Filters data={data} /> : <p role="status">Loading measurements…</p>
}

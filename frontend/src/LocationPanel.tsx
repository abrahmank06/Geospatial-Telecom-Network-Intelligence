import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { records } from './data'
import { profiles, type Selection } from './performance'
import { Details, warnings } from './ui'
import { reasons } from './reasons'

const tags = {
  ...reasons, tag_isolated: 'Unusually poor performance outside a hotspot',
}
async function inspect({ row }: Selection) {
  const eligible = row.profile !== 'insufficient'
  const [units, evidence] = await Promise.all([records('units'), eligible ? records('evidence') : []])
  const unit = units.find(u => u.quadkey === row.id)
  const result = evidence.find(e => e.quadkey === row.id)
  if (!unit || (eligible && !result)) throw Error('Missing location')
  return { unit, result }
}
const percent = (fraction: number) => (100 * fraction).toFixed(1) + '%'

export default function LocationPanel({ item, close, zoom }: {
  item: Selection; close: () => void; zoom?: () => void
}) {
  const { row, district } = item
  const button = useRef<HTMLButtonElement>(null)
  const [data, setData] = useState<Awaited<ReturnType<typeof inspect>>>()
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    button.current?.focus({ preventScroll: true })
    setFailed(false)
    inspect(item).then(value => { if (active) setData(value) }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [item, attempt])
  const unit = data?.unit
  const result = data?.result
  const labels = Object.entries(tags).filter(([k]) => result?.[k] === true)
  return <aside className="location-panel" aria-label="Area details">
    <header><h3>{district}</h3><button ref={button} onClick={close} aria-label="Close area details"><X size={18} /></button></header>
    <strong>{profiles[row.profile].name}</strong>
    <p>Results cover the whole measured area.</p>
    <dl>{[['Download', row.down, 'Mbps'], ['Upload', row.up, 'Mbps'], ['Latency', row.latency, 'ms']].map(
      ([name, value, suffix]) => <div key={name}><dt>{name}</dt><dd>{Number(value).toFixed(1)} {suffix}</dd></div>)}</dl>
    {zoom && <button className="show-area" onClick={zoom}>Show measured footprint</button>}
    <h4>Measurement confidence · {row.reliability}</h4>
    {failed ? <p role="alert">Details unavailable. <button onClick={() => retry(n => n + 1)}>Retry</button></p>
      : !unit ? <p role="status">Loading details…</p> : <>
      <p>{unit.tests.toLocaleString()} tests · {unit.devices_lower_bound === unit.devices_upper_bound
        ? unit.devices_upper_bound : unit.devices_lower_bound + '–' + unit.devices_upper_bound} devices</p>
      <h4>Estimated residents</h4>
      <p>{unit.population === null ? 'Unavailable' : Math.round(unit.population).toLocaleString('en-US')}
        {' · '}{unit.pakistan_area_km2.toPrecision(3)} km² measured</p>
      {unit.population !== null && unit.population_valid_area_fraction !== null && unit.population_valid_area_fraction < 0.999999 &&
        <p>Population data covers {percent(unit.population_valid_area_fraction)} of this area.</p>}
      {result ? <>
        <h4>Reasons to take a closer look</h4>
        {labels.length ? <ul>{labels.map(([k, name]) => <li key={k}>{name}</li>)}</ul> : <p>No reasons flagged.</p>}
        {result.tag_high_exposure === null && <p>Resident estimate unavailable.</p>}
        {result.child_removal_warning === true && <p>{warnings.removal}</p>}
        <h4>Hotspot membership</h4>
        <p>Share of measured tiles in hotspots</p>
        <p>Primary · {percent(result.d_member_child_fraction)}<br />Exploratory · {percent(result.e_member_child_fraction)}</p>
        <h4>Unusual performance</h4>
        <p>{!result.anomaly_flag ? 'No unusual pattern flagged nationally.' :
          result.anomaly_type === 'Adverse' ? 'Unusually poor performance nationally.' :
          result.anomaly_type === 'Favourable' ? 'Unusually strong performance nationally.' :
          'An unusual mix of stronger and weaker results nationally.'}</p>
        <p>{result.ifc_percentile === null ? 'Local comparison unavailable' :
          result.ifc_contextual_adverse === true ? 'Unusually poor among areas with similar population density.' : 'No unusually poor result among areas with similar population density.'}</p>
      </> : <p>Too few measurements to classify this area’s performance.</p>}
      <Details title="Technical details">
        <p>Quadkey {row.id}<br />Adaptive zoom {unit.zoom_level} · {unit.measured_child_tiles} measured tiles</p>
        {result && <p>D and E membership use tile counts.<br />IF-A percentile {result.ifa_percentile.toFixed(2)}
          <br />IF-C percentile {result.ifc_percentile?.toFixed(2) ?? 'Unavailable'}</p>}
      </Details>
    </>}
  </aside>
}

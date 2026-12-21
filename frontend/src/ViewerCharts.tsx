import type { Hotspot, Overview } from './data'
import type { Place } from './footprints'
import { metrics, numeric, quantile, sortedValues, unit } from './metrics'
import { ChartContainer } from './ui'
import { Distribution } from './Distribution'

const format = (n: number) => n.toLocaleString('en-US')

export function RegionalProfiles({ rows, selected, choose }: {
  rows: Overview[]; selected: string; choose: (id:string) => void
}) {
  return <ChartContainer title="Lower and higher performance by region">
    <div className="regional-bars">
      <div className="plot-key"><span>Lower performance</span><span>Higher performance</span></div>
      {rows.map(r => {
        const low = r.eligible ? 100*r.lower/r.eligible : null
        return <button key={r.id} aria-pressed={selected===r.id} onClick={()=>choose(r.id)}
          aria-label={'Explore '+r.name+', '+format(r.lower)+' lower and '+format(r.higher)+' higher out of '+format(r.eligible)+' analysed locations'}>
          <span>{r.name}<small>{format(r.eligible)} analysed</small></span>
          {low === null ? <span>Unavailable</span> : <>
            <strong>{low.toFixed(1)}%</strong>
            <span className="split-bar" aria-hidden><i style={{width:low+'%'}} /></span>
            <strong>{(100*r.higher/r.eligible).toFixed(1)}%</strong>
          </>}
        </button>
      })}
      <p>Each bar represents all analysed locations in that area. Select a bar to update the map.</p>
    </div>
  </ChartContainer>
}

export function PerformanceRanges({rows,national,area,local}:{
  rows:Place[]; national:Place[]; area:string; local:boolean
}) {
  if (!rows.length) return null
  return <div className="range-chart"><ChartContainer title={'Typical speeds and delay · '+area}>
    <div className="range-key"><span>25th–75th percentile</span><span>Median</span>{local && <span>Pakistan median</span>}</div>
    <div className="range-grid">{numeric.map(k=>{
      const values=sortedValues(rows,k)
      const [low,mid,high]=[0.25,0.5,0.75].map(p=>quantile(values,p))
      const reference=local ? quantile(sortedValues(national,k),0.5) : mid
      const scale=Math.max(high,reference,1)*1.1
      const position=(v:number)=>100*v/scale+'%'
      return <div className="range-item" key={k}>
        <h3>{k==='latency'?'Delay (latency)':metrics[k]} <strong>Median · {mid.toFixed(2)} {unit(k)}</strong></h3>
        <div className="range-track" aria-hidden="true">
          <i style={{left:position(low),width:position(high-low)}}/>
          {local && <b style={{left:position(reference)}}/>}
          <em style={{left:position(mid)}}/>
        </div>
        <p>25th–75th percentile · {low.toFixed(2)}–{high.toFixed(2)} {unit(k)}</p>
        {local && <p>Pakistan median · {reference.toFixed(2)} {unit(k)}</p>}
      </div>
    })}</div>
    <p className="chart-note">{format(rows.length)} selected locations. Each chart has its own scale starting at zero. Lower delay means a faster response.
      {local && ' Both medians use the same confidence filter.'}
      {rows.length<10 && ' Fewer than ten locations contribute. Interpret these ranges cautiously.'}</p>
  </ChartContainer></div>
}

export function HotspotCharts({rows,selected,exclude}:{
  rows:Hotspot[]; selected?:Hotspot; exclude:boolean
}) {
  const shown=exclude ? rows.filter(h=>!h.support_warning_lt10) : rows
  const sizes=shown.map(h=>h.distinct_parents_low+h.distinct_parents_moderate+h.distinct_parents_higher)
  const total=selected ? selected.distinct_parents_low+selected.distinct_parents_moderate+selected.distinct_parents_higher : shown.length
  const flagged=selected ? selected.adverse_parents : shown.filter(h=>h.adverse_parents>0).length
  const scope=selected ? 'locations in '+selected.hotspot_id : 'hotspots on the map'
  return <div className="overview-charts hotspot-charts">
    <div className="explorer-plot"><Distribution title={selected?'Measurement confidence':'Locations per hotspot'}
      total={total} scope={scope} rows={selected ? [
        {label:'Low',count:selected.distinct_parents_low,color:'#7f9db4'},
        {label:'Moderate',count:selected.distinct_parents_moderate},
        {label:'Higher',count:selected.distinct_parents_higher,color:'#18276c'},
      ] : [
        {label:'Under 10',count:sizes.filter(n=>n<10).length,color:'#7f9db4'},
        {label:'10–49',count:sizes.filter(n=>n>=10 && n<50).length},
        {label:'50–99',count:sizes.filter(n=>n>=50 && n<100).length},
        {label:'100+',count:sizes.filter(n=>n>=100).length},
      ]} note={selected?'Confidence reflects how many tests and devices contributed.':'A single location can change the percentage substantially in a small hotspot.'} /></div>
    <div className="explorer-plot"><Distribution title="Unusually poor performance" total={total} scope={scope}
      rows={[{label:selected?'Flagged':'At least one',count:flagged,color:'#bd5b43'},{label:selected?'No flag':'None',count:total-flagged,color:'#7f9db4'}]}
      note={selected?'Each flagged location showed unusually poor performance compared with locations across Pakistan.'
        :'Hotspots grouped by whether any contributing location showed unusually poor performance.'} /></div>
  </div>
}

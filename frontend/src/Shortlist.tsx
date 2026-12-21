import {fmt,type Screened,type Review} from './investigation'
import {Section} from './ui'

type Props={hot:boolean;candidates:Screened[];districts:Review['options'];district:string;choose:(id:string)=>void;ids:string[];toggle:(id:string)=>void}
export function Shortlist({hot,candidates,districts,district,choose,ids,toggle}:Props){
  const reach=new Map<string,number>()
  for(const r of candidates)for(const id of r.districts){
    const n=hot?r.residentsByDistrict?.get(id):r.population
    if(n!=null)reach.set(id,(reach.get(id)??0)+n)
  }
  const ranked=districts.filter(d=>(!district||d.id===district)&&reach.has(d.id)).sort((a,b)=>reach.get(b.id)!-reach.get(a.id)!)
  return <div className="review-grid">
    <Section title="Residents in candidate areas by district">
      <p>{hot?'Measured tiles split cross-border hotspots between districts. Totals above cover whole hotspots.':'Each location counts in its main district.'} Select a district to focus.</p>
      <div className="reach-list" role="region" aria-label="Residents by district" tabIndex={0}>{ranked.map(d=><button key={d.id} className="reach-row" onClick={()=>choose(d.id)}>
        <span>{d.name}</span><strong>{fmt(reach.get(d.id)!)}</strong>
        <i><i className="review-bar" style={{width:100*reach.get(d.id)!/reach.get(ranked[0].id)!+'%'}}/></i>
      </button>)}</div>
    </Section>
    <Section title="Investment shortlist">
      <p>Ordered by estimated residents. Select up to three for comparison.</p>
      <div className="reach-list" role="region" aria-label="Investment shortlist" tabIndex={0}><table><thead><tr><th>District and ID</th><th>Severity</th><th>Residents</th></tr></thead>
        <tbody>{candidates.map(r=><tr key={r.id}><td><button aria-pressed={ids.includes(r.id)} disabled={!ids.includes(r.id)&&ids.length===3} onClick={()=>toggle(r.id)}>{ids.includes(r.id)?'✓ ':''}{r.name} · {r.id}</button></td><td>{r.severity.toFixed(1)}</td><td>{fmt(r.population)}</td></tr>)}</tbody>
      </table></div>
    </Section>
  </div>
}

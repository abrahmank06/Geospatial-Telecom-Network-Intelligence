import {useCallback,useMemo,useState} from 'react'
import {MapPin,Users,Layers,ClipboardCheck} from 'lucide-react'
import {Section,Statistic} from './ui'
import {useLoad} from './useLoad'
import {download,loadReview,matches,signature,has,fmt,categories,severityCutoff,type Category,type Review,type Mode,type Item} from './investigation'
import {Shortlist} from './Shortlist'
import {ReviewPlots} from './ReviewPlots'
import {Compare,Results} from './ReviewTable'
import './investigations.css'

function Dashboard({data,mode}:{data:Review;mode:Mode}){
  const {regions,options,reasons,rules,cutoff}=data
  const [category,filter]=useState<Category|'all'>('all')
  const hot=mode==='hotspots'
  const units=hot?'hotspots':'areas'
  const [region,setRegion]=useState('PAK')
  const [district,setDistrict]=useState('')
  const [keys,setKeys]=useState<string[]>([])
  const [all,setAll]=useState(false)
  const [exact,setExact]=useState('')
  const [highlight,setHighlight]=useState(false)
  const [ids,setIds]=useState<string[]>([])
  const clear=()=>setIds([])
  const toggle=useCallback((id:string)=>setIds(old=>old.includes(id)?old.filter(k=>k!==id):old.length<3?[...old,id]:old),[])
  const districts=useMemo(()=>options.filter(d=>region==='PAK'||region===d.region),[options,region])
  const base=useMemo(()=>{
    const allowed=new Set(district?[district]:districts.map(d=>d.id))
    return data.rows.filter(r=>r.districts.some(k=>allowed.has(k)))
  },[data,districts,district])
  const matching=useMemo(()=>base.filter(r=>matches(r,keys,all)),[base,keys,all])
  const pool=useMemo(()=>category==='all'?matching:matching.filter(r=>r.category===category),[category,matching])
  const combos=useMemo(()=>{
    const groups=new Map<string,number>()
    for(const r of pool){
      const code=signature(r,reasons)
      if(code.includes('1')||code.includes('?'))groups.set(code,(groups.get(code)??0)+1)
    }
    return [...groups].sort((a,b)=>b[1]-a[1]).slice(0,10)
  },[pool,reasons])
  const rows=useMemo(()=>exact?pool.filter(r=>signature(r,reasons)===exact):pool,[pool,exact,reasons])
  const candidates=rows.filter(r=>r.category==='candidate').sort((a,b)=>b.population!-a.population!)
  const byDistrict=useMemo(()=>{
    const groups=new Map<string,Item[]>()
    for(const r of rows)for(const id of r.districts){
      if(!groups.has(id))groups.set(id,[])
      groups.get(id)!.push(r)
    }
    return groups
  },[rows])
  function reset(){clear();setExact('')}
  function choose(id:string){reset();setDistrict(id)}
  const add=(key:string)=>{reset();setKeys(keys.includes(key)?keys.filter(k=>k!==key):[...keys,key])}
  const scope={mode,category,severity_cutoff:severityCutoff,population_cutoff:cutoff,region,district,match:all?'all':'any',filters:keys.join('|')+(exact?' exact '+reasons.map((x,i)=>x.key+'='+exact[i]).join('|'):'')}
  const describe=(code:string)=>reasons.flatMap((r,i)=>code[i]==='0'?[]:[r.label+(code[i]==='?'?' unknown':'')]).join(', ')
  const missing=rows.reduce((s,r)=>s+(hot?Number(r.raw.missing_population_tiles):Number(r.population===null)),0)
  const counts=reasons.map(x=>rows.filter(r=>has(r,x.key)).length)
  const shared={rows,hot,ids,toggle,reasons}
  return <>
    <div className="explorer-filters">
      <label>Region<select value={region} onChange={e=>{setRegion(e.target.value);choose('')}}>{regions.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <label>District<select value={district} onChange={e=>choose(e.target.value)}><option value="">All districts</option>{districts.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <label>Investigation reasons<select value={all?'all':'any'} onChange={e=>{reset();setAll(e.target.value==='all')}}><option value="any">Match any</option><option value="all">Match all</option></select></label>
      <button onClick={()=>{setRegion('PAK');choose('');setKeys([]);setAll(false);filter("all")}}>Reset filters</button>
    </div>
    <dl className="stats" aria-live="polite">
      <Statistic icon={MapPin} label="Investment candidates" value={fmt(candidates.length)}/>
      <Statistic icon={Users} label="Candidate area residents" value={fmt(candidates.reduce((s,r)=>s+r.population!,0))}/>
      <Statistic icon={Layers} label={'Matching '+units} value={fmt(rows.length)}/>
      <Statistic icon={ClipboardCheck} label={categories.verify.label} value={fmt(rows.filter(r=>r.category==='verify').length)}/>
    </dl>
    <section className="candidate-rules panel">
      <h2>How {units} qualify for the shortlist</h2>
      <ul>
        <li><strong>Severity ≥ {severityCutoff} / 100</strong>Higher means worse speeds or delay.</li>
        <li><strong>About {fmt(cutoff)} residents or more</strong>Top quarter of {units} nationally.</li>
        <li><strong>{hot?'At least 10 analysed areas':'Moderate or Higher confidence'}</strong>{hot?'At most half can have Low confidence.':'No verification flag.'}</li>
      </ul>
      <p>All three conditions must hold. Less populated {units} meeting the other two qualify for targeted improvements.</p>
    </section>
    <div className="opportunity-filter" role="group" aria-label="Filter by assessment">
      <button aria-pressed={category==='all'} onClick={()=>{reset();filter('all')}}>All {units} · {fmt(matching.length)}</button>
      {(Object.keys(categories) as Category[]).map(k=>hot&&k==='unknown'?null:<button key={k} aria-pressed={category===k} onClick={()=>{reset();filter(k)}}>
        <i style={{background:categories[k].color}}/>{categories[k].label} · {fmt(matching.filter(r=>r.category===k).length)}
      </button>)}
    </div>
    {rows.length>0&&<>
      <ReviewPlots {...shared} cutoff={cutoff} region={region} district={district} clear={clear} highlight={highlight} change={()=>setHighlight(!highlight)}/>
      {candidates.length>0&&<Shortlist {...shared} candidates={candidates} districts={districts} district={district} choose={choose}/>}
      <Compare {...shared}/>
    </>}
    <p>{hot?'Primary hotspots touching the selected area count once. Speeds and delay are medians across contributing areas.':'Analysed areas with Low or better confidence, grouped by main district.'} Estimates cover whole {units}. {!!missing&&<>Population unavailable for {missing} {hot?'measured tiles':'areas'}. Only known estimates contribute.</>}</p>
    <div className="review-grid">
      <Section title="Reasons to investigate">
        <p>Select bars to filter. Reasons can overlap. Clear all to include unflagged {units}.</p>
        {reasons.map((x,i)=><button className="reason" key={x.key} aria-pressed={keys.includes(x.key)} onClick={()=>add(x.key)}>
          <span>{keys.includes(x.key)?'✓ ':''}{x.label}</span><strong>{fmt(counts[i])}</strong>
          <i><i className="review-bar" style={{width:100*counts[i]/(rows.length||1)+'%'}}/></i>
        </button>)}
      </Section>
      <Section title="Common combinations">
        <p>Each column counts one exact combination within your filters. Filled dots mark reasons present. A question mark means unknown. Select a column to isolate it.</p>
        {!combos.length?<p>No confirmed or unknown reasons.</p>:<div className="upset" role="region" aria-label="Reason combinations" tabIndex={0}>
          <div><b>Top {combos.length} patterns</b>{reasons.map(x=><span key={x.key}>{x.label}</span>)}</div>
          {combos.map(([code,n])=><button key={code} title={describe(code)} aria-label={fmt(n)+' · '+describe(code)} aria-pressed={exact===code} onClick={()=>{clear();setExact(exact===code?'':code)}}>
            <b>{fmt(n)}<i style={{height:100*n/combos[0][1]+'px'}}/></b>
            {reasons.map((x,i)=><span key={x.key} className={code[i]==='1'?'filled':''}>
              {i>=code.indexOf('1')&&i<code.lastIndexOf('1')&&<i/>}{code[i]==='?'?'?':code[i]==='1'?'●':'○'}</span>)}
          </button>)}
        </div>}
        {exact&&<div className="pager"><button onClick={reset}>Clear combination</button></div>}
      </Section>
    </div>
    <details><summary>How reasons and severity are defined</summary>
      <p>Severity averages the percentile ranks for slow download, slow upload and long delay against all analysed areas in Pakistan. Higher values mean worse performance. {hot&&'Severity compares hotspot medians with individual areas. The performance reasons compare each hotspot with other primary hotspots.'} The number of reasons is never a priority score.</p>
      <p>High exposure starts at about {fmt(hot?rules.hotspotCutoff:rules.locationCutoff)} estimated residents{!hot&&' and requires lower network performance'}. {hot&&<>Many unusually poor results means at least {rules.adverseCutoff}% of contributors. Under 10 contributors means limited support.</>}</p>
      {reasons.map(x=><p key={x.key}><strong>{x.label}</strong> · {x.definition}</p>)}
    </details>
    {!rows.length?<p role="status">No matches. Clear a reason or reset filters.</p>:<>

      <Section title="Reasons by district">
        <p>Darker cells show a larger share of matching {units} in that district. Select a district to focus. {hot&&'A hotspot can touch several districts. District totals overlap.'}</p>
        <div className="district-grid" role="region" aria-label="Reasons by district" tabIndex={0}><table><thead><tr><th>District</th><th>Matches</th>{reasons.map(x=><th key={x.key}>{x.label}</th>)}</tr></thead>
        <tbody>{districts.map(d=>{
          const group=byDistrict.get(d.id)
          if(!group||district&&district!==d.id)return null
          return <tr key={d.id}><th><button onClick={()=>choose(d.id)}>{d.name}</button></th><td>{fmt(group.length)}</td>
            {reasons.map(x=>{
              const n=group.filter(r=>has(r,x.key)).length
              const share=n/group.length
              return <td key={x.key} title={n+' of '+group.length} style={{background:'rgba(46,73,177,'+(share>.6?.8+.2*share:.9*share)+')',color:share>.6?'white':'#10172d'}}>{(share*100).toFixed(1)}%</td>
            })}</tr>
        })}</tbody></table></div>
      </Section>
      <Results key={JSON.stringify(scope)} {...shared} save={()=>download(rows,scope,reasons)}/>
    </>}
  </>
}

function View({mode}:{mode:Mode}){
  const {result,pending}=useLoad(useCallback(()=>loadReview(mode),[mode]))
  return result?<Dashboard data={result} mode={mode}/>:pending
}
export default function Investigations(){
  const [mode,setMode]=useState<Mode>('hotspots')
  return <div className="investigations">
    <div className="layer-switch">{(['hotspots','locations'] as const).map(m=><button key={m} aria-pressed={mode===m} onClick={()=>setMode(m)}>{m==='locations'?'Individual areas':'Performance hotspots'}</button>)}</div>
    <View key={mode} mode={mode}/>
  </div>
}

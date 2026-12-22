import {Link} from 'react-router-dom'
import {ArrowRight,ArrowUpRight,Play,RadioTower} from 'lucide-react'
import {Atlas,loadAtlas} from './Atlas'
import {useLoad} from './useLoad'
import './landing.css'

const topics=[
  ['Overview','What share of Pakistan do the tests represent?','/overview'],
  ['Network Explorer','How do speeds and delay vary by district?','/network-explorer'],
  ['Performance Hotspots','Where do slower connections cluster?','/hotspots'],
  ['Unusual Performance','Which areas stand out from the rest?','/anomalies'],
  ['Investment Opportunities','Where should teams assess network upgrades?','/investigations'],
  ['Project Presentation','How did we turn speed tests into findings?','/presentation']
]

function Sketch({index}:{index:number}){
  return <svg className="sketch" viewBox="0 0 96 64" fill="none" aria-hidden>
    {index===0&&<><circle cx="48" cy="32" r="23" stroke="#d2dffa" strokeWidth="10"/><path d="M48 9a23 23 0 1 1-23 23" stroke="currentColor" strokeWidth="10"/><circle cx="48" cy="32" r="6" fill="#56b9af"/></>}
    {index===1&&[12,23,36,49,40,30,17,10].map((h,i)=><rect key={i} x={7+i*10.5} y={57-h} width="8" height={h} rx="2" fill={i===3?'#304db5':'#8eb4ea'}/>)}
    {index===2&&[[18,31],[35,21],[33,43],[52,33],[71,16],[77,43]].map(([x,y],i)=><g key={i}><circle cx={x} cy={y} r={i<4?15:10} fill="#4979df" opacity=".15"/><circle cx={x} cy={y} r="4" fill="currentColor"/></g>)}
    {index===3&&<><path d="M4 38H21L30 28 40 42 54 10 64 49 75 33H92" stroke="currentColor" strokeWidth="3" strokeLinejoin="round"/><circle cx="54" cy="10" r="6" fill="#d26245" stroke="white" strokeWidth="2"/></>}
    {index===4&&<><path stroke="#8297bf" strokeDasharray="3 3" d="M5 32H91M49 3V61"/>{[[16,39],[36,47],[33,17],[60,40],[68,16],[85,24]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i===4?10:6} fill={i>3?'#cf5b3e':'#769de3'}/>)}</>}
    {index===5&&<><rect x="17" y="9" width="63" height="42" rx="5" fill="#dfe9ff" stroke="currentColor" strokeWidth="2"/><path d="M43 20V40L60 30Z" fill="currentColor"/><path d="M48 52V59M36 60H60" stroke="currentColor" strokeWidth="3"/></>}
  </svg>
}

export function Wordmark(){
  return <Link to="/" className="wordmark" aria-label="PakConnect home"><RadioTower size={25} aria-hidden/><span>Pak<b>Connect</b></span></Link>
}

export default function Landing(){
  const {result,pending}=useLoad(loadAtlas)
  return <div className="landing">
    <header><Wordmark/><Link to="/methodology">Model Selection &amp; Limitations <ArrowUpRight size={16}/></Link></header>
    <section className="cover">
      <div className="cover-copy">
        <div className="edition">Mobile networks · Q1 2025</div>
        <h1>Mapping Pakistan’s<br/><em>digital connectivity.</em></h1>
        <p>Explore mobile speeds and delays across Pakistan. See where poor performance clusters and which areas warrant a closer look.</p>
        <div className="cover-actions">
          <Link to="/overview">Explore dashboard <ArrowRight size={18}/></Link>
          <Link to="/presentation"><Play size={15} fill="currentColor"/> View presentation</Link>
        </div>
      </div>
      <figure>{result?<><Atlas outline={result.outline}/><figcaption>Measured areas · Illustrative towers and connections</figcaption></>:pending}</figure>
    </section>
    {result&&<dl className="opening-stats">{[
      [result.tests,'Mobile speed tests'],[result.tiles,'Measured tiles'],[result.pak.eligible,'Analysed areas'],[result.pak.primary_count,'Primary hotspots']
    ].map(([value,label])=><div key={label}><dt>{label}</dt><dd>{value.toLocaleString('en-US')}</dd></div>)}</dl>}
    <h2>Explore by question</h2>
    <div className="topics">{topics.map(([name,question,path],i)=><Link key={path} to={path}>
      <div><h3>{name} <ArrowUpRight size={16}/></h3><p>{question}</p></div><Sketch index={i}/>
    </Link>)}</div>
    <footer>Data sources · Ookla, WorldPop and geoBoundaries</footer>
  </div>
}

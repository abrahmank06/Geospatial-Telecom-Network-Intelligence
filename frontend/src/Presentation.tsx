import {useEffect,useRef,useState} from 'react'
import {Link,useNavigate,useSearchParams} from 'react-router-dom'
import {ArrowLeft,ArrowRight,Grid2X2,Maximize,Minimize,X} from 'lucide-react'
import {Wordmark} from './Landing'
import {severityCutoff} from './investigation'
import {loadAtlas} from './Atlas'
import {methodology} from './data'
import {useLoad} from './useLoad'
import {SlideVisual} from './SlideVisual'
import './presentation.css'

async function loadDeck(){
  const [atlas,info]=await Promise.all([loadAtlas(),methodology()])
  return {...atlas,info}
}
export type DeckData=Awaited<ReturnType<typeof loadDeck>>

const slides=[
  ['PakConnect · Q1 2025','Mapping Pakistan’s digital connectivity',
    'Mobile speed tests across Pakistan',
    'January to March 2025',
    'Local differences in speed and delay'],
  ['Project objectives','Three questions guide the analysis',
    'Compare network performance across districts',
    'Find clusters of slower connections',
    'Identify places for field checks'],
  ['Data & preparation','From speed tests to measured areas',
    'Combine Ookla tests, WorldPop estimates and district boundaries',
    'Median Zoom 16 tile area in Pakistan ≈ 0.27 km²',
    'Keep Moderate or Higher tiles at zoom 16 or 15. Group the rest at zoom 14.'],
  ['Data mining','Three ways to spot a problem',
    'Download speed — how fast data arrives',
    'Upload speed — how fast data is sent',
    'Latency — how long a response takes'],
  ['Key findings','Where slower results cluster',
    'Lower performance is relative to other measured areas',
    'Hotspots require evidence from several nearby areas',
    'Unusual results can occur outside hotspots too'],
  ['Investment opportunities','Where should teams look first?',
    'Severity score of '+severityCutoff+'/100 or higher',
    'At least 10 contributing areas, with no more than half rated Low',
    'Check demand, capacity and costs before investing']
]

export default function Presentation(){
  const {result,pending}=useLoad(loadDeck)
  const [params,setParams]=useSearchParams()
  const navigate=useNavigate()
  const page=Number(params.get('slide'))
  const index=Number.isInteger(page)&&page>=1&&page<=slides.length?page-1:0
  const [section,title,...points]=slides[index]
  const [full,setFull]=useState(false)
  const [error,setError]=useState(false)
  const deck=useRef<HTMLDivElement>(null)
  const picker=useRef<HTMLDialogElement>(null)
  const last=index===slides.length-1
  function go(i:number){
    picker.current?.close()
    if(i>=0&&i<slides.length)setParams({slide:String(i+1)},{replace:true})
  }
  function exit(){
    if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{})
    navigate('/')
  }
  useEffect(()=>{
    const update=()=>setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange',update)
    return ()=>document.removeEventListener('fullscreenchange',update)
  },[])
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(picker.current?.open||e.altKey||e.ctrlKey||e.metaKey||e.defaultPrevented)return
      if(e.key==='Escape'){if(!document.fullscreenElement)exit();return}
      if(e.key===' '&&(e.target as HTMLElement).closest('button,a'))return
      if(!['ArrowLeft','ArrowRight',' ','Home','End'].includes(e.key))return
      e.preventDefault()
      go(e.key==='Home'?0:e.key==='End'?slides.length-1:index+(e.key==='ArrowLeft'?-1:1))
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  })
  async function fullscreen(){
    try{
      if(document.fullscreenElement)await document.exitFullscreen()
      else await deck.current?.requestFullscreen()
    }catch{setError(true)}
  }
  return <div className="deck" ref={deck}>
    <header><Wordmark/><div>
      <Link to="/methodology">Model Selection &amp; Limitations</Link>
      {document.fullscreenEnabled&&<button onClick={fullscreen} aria-label={full?'Exit fullscreen':'Enter fullscreen'}>{full?<Minimize/>:<Maximize/>}</button>}
      <button onClick={exit} aria-label="Exit presentation"><X/></button>
    </div></header>
    <article key={index} className={[0,4,5].includes(index)?'deck-dark':''} aria-label={'Slide '+(index+1)+' of '+slides.length}>
      <div className="slide-body">
        <div className="slide-text" aria-live="polite">
          <div className="edition">{section}</div>
          <h1>{title}</h1><ul>{points.map(point=><li key={point}>{point}</li>)}</ul>
          {last&&<Link className="deck-cta" to="/overview" state={{fromPresentation:true}}>Explore dashboard <ArrowRight size={18}/></Link>}
        </div>
        <div className="slide-visual">{result?<SlideVisual data={result} index={index}/>:pending}</div>
      </div>
    </article>
    <footer>
      <progress value={index+1} max={slides.length} aria-label="Presentation progress"/>
      <button disabled={!index} aria-label="Previous slide" onClick={()=>go(index-1)}><ArrowLeft/><span>Previous</span></button>
      <button onClick={()=>picker.current?.showModal()} aria-haspopup="dialog" aria-label="Slide overview"><Grid2X2/>{index+1} / {slides.length}</button>
      {last?<Link to="/overview" state={{fromPresentation:true}}>Dashboard <ArrowRight/></Link>:<button aria-label="Next slide" onClick={()=>go(index+1)}><span>Next</span><ArrowRight/></button>}
      {error&&<small role="status">Fullscreen is unavailable in this browser.</small>}
    </footer>
    <dialog ref={picker} aria-label="Select a slide">
      <header><h2>Slide overview</h2><button aria-label="Close slide overview" onClick={()=>picker.current?.close()}><X/></button></header>
      {slides.map((s,i)=><button key={s[0]} aria-current={index===i?'step':undefined} onClick={()=>go(i)}>{String(i+1).padStart(2,'0')} · {s[1]}</button>)}
    </dialog>
  </div>
}

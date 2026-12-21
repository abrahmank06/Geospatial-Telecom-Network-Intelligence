import {useEffect,useRef,useState} from 'react'
import {Link,useNavigate,useSearchParams} from 'react-router-dom'
import {ArrowLeft,ArrowRight,Grid2X2,Maximize,Minimize,X} from 'lucide-react'
import {Wordmark} from './Landing'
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
  ['PakConnect · Q1 2025','Mapping Pakistan’s digital connectivity','Where do mobile connections struggle, and which places deserve a closer look? We studied speed tests across Pakistan from January to March 2025.'],
  ['The problem','A national average hides local gaps','People run more tests in some places than others. A national average can give those places too much influence. A blank spot on the map tells us we lack evidence there.'],
  ['Project objectives','Three questions guide the analysis','We compare areas across Pakistan, look for patterns that extend beyond a single test and identify places where a field investigation could be useful.'],
  ['Data sources','What did we measure?','A speed test tells us how a connection performed at one point in time. We added population estimates and district boundaries to put those measurements in context.'],
  ['Spatial integration','Putting the layers together','We filtered the global tiles to Pakistan, clipped the measured footprints at the boundary and matched them with districts. We estimated residents using the share of each population cell inside the footprint.'],
  ['Adaptive aggregation','Keep detail where tests are plentiful','We retained well-supported tiles and combined nearby sparse ones in two steps. Each test counts once. The numbers on the right identify the final groups.'],
  ['Preparing the data','Which areas can we compare?','Both test and device counts must meet the minimum. We modelled areas with Low or better confidence. Before clustering, we reduced the skew in download speed and delay, then put all three measures on comparable scales.'],
  ['Network profiles · K-Means','Two patterns of performance','We grouped analysed areas by download speed, upload speed and latency. The profiles overlap, so a lower result alone cannot establish a service failure.'],
  ['Performance hotspots · DBSCAN','Where do slower results cluster?','We mapped each lower-performing area back to its measured tiles. Counting distinct contributing areas prevents one large area from creating a hotspot by itself.'],
  ['Unusual results · Isolation Forest','Which measurements stand out?','We set aside the most unusual 5% for review. Some were unusually strong. Others showed poor results or a mix of strengths and weaknesses.'],
  ['Investment screening','Where should teams look first?','We screened primary hotspots for severe performance issues, high population exposure and reliable evidence. Smaller communities meeting the other criteria remain visible under targeted improvements.'],
  ['Conclusion','A starting point for fieldwork','Test local conditions before committing funds. These estimates describe residents within measured areas. Subscriber counts, causes, network capacity and upgrade costs still need local evidence.']
]

export default function Presentation(){
  const {result,pending}=useLoad(loadDeck)
  const [params,setParams]=useSearchParams()
  const navigate=useNavigate()
  const page=Number(params.get('slide'))
  const index=Number.isInteger(page)&&page>=1&&page<=slides.length?page-1:0
  const [section,title,copy]=slides[index]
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
      <Link to="/methodology">Method notes</Link>
      {document.fullscreenEnabled&&<button onClick={fullscreen} aria-label={full?'Exit fullscreen':'Enter fullscreen'}>{full?<Minimize/>:<Maximize/>}</button>}
      <button onClick={exit} aria-label="Exit presentation"><X/></button>
    </div></header>
    <article key={index} className={[0,5,8,11].includes(index)?'deck-dark':''} aria-label={'Slide '+(index+1)+' of '+slides.length}>
      <div className="slide-body">
        <div className="slide-text" aria-live="polite">
          <div className="edition">{section}</div>
          <h1>{title}</h1><p>{copy}</p>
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

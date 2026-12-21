import { useCallback, lazy, StrictMode, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import { Activity, BookOpen, CalendarDays, ChevronRight, Grid2X2, LayoutDashboard,
  MapPinned, Menu, PanelLeftClose, PanelLeftOpen, RadioTower, ScanSearch, TrendingDown, X } from 'lucide-react'
import { overview, type Overview } from './data'
import { OverviewDistribution } from './Distribution'
import { Coverage, Comparison, lowerShare } from './OverviewDetails'
import { RegionalProfiles } from './ViewerCharts'
import { ErrorState, Loading, Notice, PageHeader, Section, Statistic } from './ui'
import '@fontsource-variable/geist'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './styles.css'

const pages = [
  { path: '/overview', title: 'Overview', icon: LayoutDashboard, description: 'Mobile network performance across measured areas in Pakistan.' },
  { path: '/network-explorer', title: 'Network Explorer', icon: MapPinned, description: 'Explore download speed, upload speed and latency across measured areas.' },
  { path: '/hotspots', title: 'Performance Hotspots', icon: RadioTower, description: 'Find clusters of nearby measurements showing lower network performance.' },
  { path: '/anomalies', title: 'Unusual Performance', icon: Activity, description: 'See which areas stand out and why.' },
  { path: '/investigations', title: 'Investment Opportunities', icon: ScanSearch, description: 'Find areas to assess for network upgrades. Costs, capacity and financial returns still need local review.' },
  { path: '/presentation', title: 'Project Presentation', icon: BookOpen, description: '' },
  { path: '/methodology', title: 'Method notes', icon: BookOpen, description: 'Learn how the measurements were collected, how results were compared and where evidence is limited.' },
]

const Presentation = lazy(() => import('./Presentation'))
const Landing = lazy(() => import('./Landing'))
const PakistanMap = lazy(() => import('./PakistanMap'))
const Explorer = lazy(() => import('./Explorer'))
const Hotspots = lazy(() => import('./Hotspots'))
const Anomalies = lazy(() => import('./UnusualPerformance'))
const Investigations = lazy(() => import('./Investigations'))
const Methodology = lazy(() => import('./Methodology'))

function DashboardIntro({ ready, finish }: { ready: boolean; finish: () => void }) {
  const [minimumElapsed, setMinimumElapsed] = useState(false)
  const [expired, setExpired] = useState(false)
  const leaving = expired || (ready && minimumElapsed)
  useEffect(() => {
    const minimum = window.setTimeout(() => setMinimumElapsed(true), 650)
    // Reveal normal inline loading and retry controls even if the map never goes idle.
    const limit = window.setTimeout(() => setExpired(true), 6000)
    return () => { clearTimeout(minimum); clearTimeout(limit) }
  }, [])
  useEffect(() => {
    if (!leaving) return
    const delay = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 240
    const timer = window.setTimeout(finish, delay)
    return () => clearTimeout(timer)
  }, [leaving, finish])
  return <div className={'dashboard-intro' + (leaving ? ' leaving' : '')} role="status">
    <div><RadioTower size={38} aria-hidden/>Pak<b>Connect</b></div>
    <p>Preparing your dashboard…</p>
    <span aria-hidden="true"/>
  </div>
}

function OverviewPage({ onSettled }: { onSettled?: () => void }) {
  const [rows, setRows] = useState<Overview[]>()
  const [scope, setScope] = useState('PAK')
  const picker = useRef<HTMLSelectElement>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    overview().then(rows => { if (active) setRows(rows) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [attempt])
  useEffect(() => {
    if (failed) onSettled?.()
  }, [failed, onSettled])
  if (failed) return <ErrorState retry={() => { setFailed(false); setAttempt(n => n + 1) }} />
  if (!rows) return <Loading />
  const data = rows.find(r => r.id === scope)!
  function choose(id: string) {
    setScope(id)
    picker.current?.focus({ preventScroll: true })
    picker.current?.scrollIntoView({ block: 'start' })
  }
  return <>
    <div className="scope-picker">
      <label htmlFor="geography">Geography</label>
      <select id="geography" ref={picker} value={scope} onChange={e => setScope(e.target.value)}>
        {rows.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select>
      {scope !== 'PAK' && <button onClick={() => choose('PAK')}>View all Pakistan</button>}
    </div>
    <dl className="stats" aria-label={data.name} aria-live="polite">
      <Statistic label="Analysed areas" value={data.eligible.toLocaleString('en-US')} icon={Grid2X2} />
      <Statistic label="Lower performance" value={lowerShare(data)} icon={TrendingDown} />
      <Statistic label="Primary hotspots" value={String(data.primary_count)} icon={RadioTower} />
      <Statistic label="Unusually poor performance" value={String(data.adverse)} icon={Activity} />
    </dl>
    <Section title={'Network performance · ' + data.name}>
      <Suspense fallback={<p role="status">Loading map…</p>}><PakistanMap onSettled={onSettled} key={scope} scope={scope} resetScope={() => choose('PAK')} /></Suspense>
    </Section>
    <Notice>Lower performance is relative to other areas across Pakistan. Blank areas may have no measurements or be hidden by map filters. The map cannot tell us where service is unavailable.</Notice>
    <div className="overview-charts">
      <Coverage data={data} />
      <OverviewDistribution data={data} />
    </div>
    <RegionalProfiles rows={rows} selected={scope} choose={choose} />
    <Comparison regions={rows.slice(1)} selected={scope} choose={choose} />
    <details className="interpretation"><summary>Understanding these results</summary>
      <p>Testing varies by area. Of {data.parents.toLocaleString('en-US')} measured areas in {data.name},
        {' '}{(data.parents - data.eligible).toLocaleString('en-US')} had too few measurements for analysis.
        The lower performance percentage uses only analysed areas.</p>
      <p>Each area belongs to the region of its dominant district. Coverage uses the individual measured tiles assigned to the region.
        {' '}These figures describe where tests took place. They cannot tell us where mobile service is available.</p>
      <NavLink to="/presentation">View presentation</NavLink>
    </details>
  </>
}

function Sidebar({ close, compact }: { close?: () => void; compact: boolean }) {
  return <div className="side-content">
    <div className="brand"><NavLink to="/" onClick={close} aria-label="PakConnect home" className="flex items-center gap-2"><RadioTower aria-hidden size={26} strokeWidth={2.2} />
      {!compact && <span>Pak<span>Connect</span></span>}</NavLink>
      {close && <button className="icon ml-auto" onClick={close} aria-label="Close navigation"><X /></button>}
    </div>
    <nav aria-label="Main">
      {pages.filter(page=>page.path!=='/methodology').map(({ path, title, icon: Icon }) => <NavLink key={path} to={path} end onClick={close}
        aria-label={title} title={compact ? title : undefined}>
        <Icon aria-hidden size={19} />{!compact && title}
      </NavLink>)}
    </nav>
    <div className="period" title="Observation period, Q1 2025"><CalendarDays size={18} aria-hidden />
      {!compact && <div>Observation period<strong>Q1 2025</strong></div>}
    </div>
  </div>
}

function AppShell() {
  const { pathname, key, state } = useLocation()
  const action = useNavigationType()
  const [readyKey, setReadyKey] = useState<string>()
  const [finishedKey, setFinishedKey] = useState<string>()
  const intro = pathname === '/overview' && action === 'PUSH' && state?.fromPresentation && finishedKey !== key
  const settled = useCallback(() => setReadyKey(key), [key])
  const finish = useCallback(() => setFinishedKey(key), [key])
  const current = pages.find(page => page.path === pathname)
  const drawer = useRef<HTMLDialogElement>(null)
  const main = useRef<HTMLElement>(null)
  const [compact, setCompact] = useState(false)
  useEffect(() => {
    document.title = pathname==='/' ? 'PakConnect · Mobile networks in Pakistan' : (current?.title ?? 'Overview') + ' · PakConnect'
    drawer.current?.close()
    if (!intro) main.current?.focus()
  }, [current,pathname,intro])
  useEffect(() => {
    const wide = matchMedia('(min-width: 901px)')
    const close = () => drawer.current?.close()
    wide.addEventListener('change', close)
    return () => wide.removeEventListener('change', close)
  }, [])
  if(pathname==='/presentation')return <main className="opening" ref={main} tabIndex={-1}><Suspense fallback={<Loading/>}><Presentation/></Suspense></main>
  if(pathname==='/')return <main className="opening" ref={main} tabIndex={-1}><Suspense fallback={<Loading/>}><Landing/></Suspense></main>
  return <><div inert={!!intro} className={compact ? 'shell compact' : 'shell'}>
    <aside className="sidebar"><Sidebar compact={compact} /></aside>
    <dialog ref={drawer} aria-label="Site navigation" onClick={e => {
      if (e.target === drawer.current) drawer.current.close()
    }}><Sidebar compact={false} close={() => drawer.current?.close()} /></dialog>
    <div className="workspace">
      <header className="topbar">
        <button className="icon desktop" aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setCompact(!compact)}>{compact ? <PanelLeftOpen /> : <PanelLeftClose />}</button>
        <button className="icon mobile" aria-label="Open navigation" aria-haspopup="dialog" onClick={() => drawer.current?.showModal()}><Menu /></button>
        <span className="country">Pakistan</span><ChevronRight className="country" size={15} aria-hidden />
        <span className="current">{current?.title}</span>
        <span className="date ml-auto"><CalendarDays size={16} aria-hidden />Q1 2025</span>
      </header>
      <main ref={main} tabIndex={-1}>
        <Routes>
          {pages.filter(page=>page.path!=='/presentation').map(page => <Route key={page.path} path={page.path} element={<>
            <PageHeader title={page.title}>{page.description}</PageHeader>
            {page.path === '/overview' && <OverviewPage onSettled={intro ? settled : undefined} />}
            {page.path === '/network-explorer' && <Suspense fallback={<Loading />}><Explorer /></Suspense>}
            {page.path === '/hotspots' && <Suspense fallback={<Loading />}><Hotspots /></Suspense>}
            {page.path === '/anomalies' && <Suspense fallback={<Loading />}><Anomalies /></Suspense>}
            {page.path === '/investigations' && <Suspense fallback={<Loading />}><Investigations /></Suspense>}
            {page.path === '/methodology' && <Suspense fallback={<Loading />}><Methodology /></Suspense>}
          </>} />)}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  </div>
  {intro && <DashboardIntro key={key} ready={readyKey === key} finish={finish}/>}
  </>
}

createRoot(document.getElementById('root')!).render(<StrictMode><HashRouter><AppShell /></HashRouter></StrictMode>)

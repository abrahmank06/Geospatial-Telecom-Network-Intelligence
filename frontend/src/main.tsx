import { lazy, StrictMode, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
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
  { path: '/', title: 'Overview', icon: LayoutDashboard, description: 'Mobile network performance across measured locations in Pakistan.' },
  { path: '/network-explorer', title: 'Network Explorer', icon: MapPinned, description: 'Explore download speed, upload speed and latency at measured locations.' },
  { path: '/hotspots', title: 'Performance Hotspots', icon: RadioTower, description: 'Find areas where nearby locations show lower network performance.' },
  { path: '/anomalies', title: 'Unusual Performance', icon: Activity, description: 'See which locations stand out and why.' },
  { path: '/investigations', title: 'Investment Opportunities', icon: ScanSearch, description: 'Find areas to assess for network upgrades. Costs, capacity and financial returns still need local review.' },
  { path: '/methodology', title: 'About the Analysis', icon: BookOpen, description: 'Learn how the measurements were collected, how results were compared and where evidence is limited.' },
]

const PakistanMap = lazy(() => import('./PakistanMap'))
const Explorer = lazy(() => import('./Explorer'))
const Hotspots = lazy(() => import('./Hotspots'))
const Anomalies = lazy(() => import('./UnusualPerformance'))
const Investigations = lazy(() => import('./Investigations'))
const Methodology = lazy(() => import('./Methodology'))

function OverviewPage() {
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
      <Statistic label="Analysed locations" value={data.eligible.toLocaleString('en-US')} icon={Grid2X2} />
      <Statistic label="Lower performance" value={lowerShare(data)} icon={TrendingDown} />
      <Statistic label="Primary hotspots" value={String(data.primary_count)} icon={RadioTower} />
      <Statistic label="Unusually poor performance" value={String(data.adverse)} icon={Activity} />
    </dl>
    <Section title={'Network performance · ' + data.name}>
      <Suspense fallback={<p role="status">Loading map…</p>}><PakistanMap key={scope} scope={scope} resetScope={() => choose('PAK')} /></Suspense>
    </Section>
    <Notice>Lower performance is relative to other locations across Pakistan. Blank areas may have no measurements or be hidden by map filters. The map cannot tell us where service is unavailable.</Notice>
    <div className="overview-charts">
      <Coverage data={data} />
      <OverviewDistribution data={data} />
    </div>
    <RegionalProfiles rows={rows} selected={scope} choose={choose} />
    <Comparison regions={rows.slice(1)} selected={scope} choose={choose} />
    <details className="interpretation"><summary>Understanding these results</summary>
      <p>Testing varies by area. Of {data.parents.toLocaleString('en-US')} measured locations in {data.name},
        {' '}{(data.parents - data.eligible).toLocaleString('en-US')} had too few measurements for analysis.
        The lower performance percentage uses only analysed locations.</p>
      <p>Each location belongs to the region of its dominant district. Coverage uses the individual measured tiles assigned to the region.
        {' '}These figures describe where tests took place. They cannot tell us where mobile service is available.</p>
      <NavLink to="/methodology">About the Analysis</NavLink>
    </details>
  </>
}

function Sidebar({ close, compact }: { close?: () => void; compact: boolean }) {
  return <div className="side-content">
    <div className="brand"><RadioTower aria-hidden size={26} strokeWidth={2.2} />
      {!compact && <span>Pak<span>Connect</span></span>}
      {close && <button className="icon ml-auto" onClick={close} aria-label="Close navigation"><X /></button>}
    </div>
    <nav aria-label="Main">
      {pages.map(({ path, title, icon: Icon }) => <NavLink key={path} to={path} end onClick={close}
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
  const { pathname } = useLocation()
  const current = pages.find(page => page.path === pathname)
  const drawer = useRef<HTMLDialogElement>(null)
  const main = useRef<HTMLElement>(null)
  const [compact, setCompact] = useState(false)
  useEffect(() => {
    document.title = (current?.title ?? 'Overview') + ' · PakConnect'
    drawer.current?.close()
    main.current?.focus()
  }, [current])
  useEffect(() => {
    const wide = matchMedia('(min-width: 901px)')
    const close = () => drawer.current?.close()
    wide.addEventListener('change', close)
    return () => wide.removeEventListener('change', close)
  }, [])
  return <div className={compact ? 'shell compact' : 'shell'}>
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
          {pages.map(page => <Route key={page.path} path={page.path} element={<>
            <PageHeader title={page.title}>{page.description}</PageHeader>
            {page.path === '/' && <OverviewPage />}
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
}

createRoot(document.getElementById('root')!).render(<StrictMode><HashRouter><AppShell /></HashRouter></StrictMode>)

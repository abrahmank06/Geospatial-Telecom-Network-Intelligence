import { useEffect, useRef, useState } from 'react'
import { LngLatBounds, Map, ScaleControl, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Maximize, Minus, Plus } from 'lucide-react'
import { boundaries, centroids, districtNames, levels } from './data'
import { blues, confidence, performanceScale, metrics, unit, type ExplorerMap } from './metrics'
import { addPerformance, colors, individualZoom, profiles, type Visibility } from './performance'
import { MapContainer } from './ui'
import { addHotspots, type HotspotView } from './hotspotMap'
import LocationPanel from './LocationPanel'
import type { Selection } from './performance'
import type { Mode } from './footprints'
import 'maplibre-gl/dist/maplibre-gl.css'

setWorkerUrl(workerUrl)
const districtZoom = 6.5

function labels(source: string, minzoom: number, maxzoom: number) {
  return {
    id: source + '-labels', source, type: 'symbol' as const, minzoom, maxzoom,
    layout: {
      'text-field': '{shapeName}', 'text-font': ['Arial'], 'text-size': 12,
      'text-max-width': 8, 'text-padding': 6,
    },
    paint: { 'text-color': '#414e67', 'text-halo-color': '#fff', 'text-halo-width': 1.5 },
  }
}

function Legend({ view, grouped }: { view: ExplorerMap; grouped: boolean }) {
  const { metric, scales } = view
  const bands = (palette: string[], labels: string[]) => <div className="metric-bands">
    {labels.map((label,i) => <span key={i}><i style={{ background: palette[i] }} />{label}</span>)}
  </div>
  if (metric === 'profile' || metric === 'reliability') {
    const profile = metric === 'profile'
    return <>
      {grouped && <><span>{profile ? 'Lower share among analysed areas' : 'Share meeting Low or above'}</span>
        {bands(profile ? performanceScale : blues, ['0–20%', '20–40%', '40–60%', '60–80%', '80–100%'])}</>}
      <span>{grouped ? 'Individual areas' : metrics[metric]}</span>
      {profile ? bands([colors[0], colors[4], confidence[0]], ['Higher','Lower','Insufficient']) : bands(confidence, [...levels])}
      {grouped && <span>Grey groups have no qualifying areas.</span>}
    </>
  }
  const { cuts, colors: palette } = scales[metric]
  const edges = cuts.map(v => v.toFixed(2))
  return <><span>{metrics[metric]} ({unit(metric)})</span>
    {bands(palette, ['< ' + edges[0], ...edges.slice(1).map((end,i) => edges[i] + '–' + end), '≥ ' + edges[3]])}
    <span>Fixed national bands. {grouped ? 'Groups show medians. Larger circles include more areas.' : 'Each colour represents one area’s measurement.'}</span></>
}

export type MapOverlay = { district: string; attach: (map: Map) => void; legend: React.ReactNode }
export default function PakistanMap({ scope, resetScope, explorer, hotspots, overlay, onSettled }: { onSettled?: () => void; scope: string; resetScope: () => void; explorer?: ExplorerMap; hotspots?: HotspotView; overlay?: MapOverlay }) {
  const district = overlay?.district || explorer?.district
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<Map | null>(null)
  const reset = useRef<() => void>(() => {})
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState('Loading boundaries…')
  const [error, setError] = useState('')
  useEffect(() => {
    if (!status || error) onSettled?.()
  }, [status, error, onSettled])
  const [grouped, setGrouped] = useState(true)
  const [edges,setEdges]=useState(true)
  const [mode, setMode] = useState<Mode>('dots')
  const [selection, select] = useState<Selection>()
  const [visible, setVisible] = useState<Visibility>({ higher: true, lower: true, insufficient: !!explorer })
  const updateLayers = useRef<ReturnType<typeof addPerformance> | null>(null)
  const focusHotspot = useRef<ReturnType<typeof addHotspots> | null>(null)
  useEffect(()=>{
    if(!status && hotspots && map.current?.getLayer('tile-edges'))
      map.current.setLayoutProperty('tile-edges','visibility',edges?'visible':'none')
  },[status,edges,!!hotspots])
  useEffect(() => {
    if (!status && hotspots && focusHotspot.current)
      map.current?.setFilter('analysed', hotspots.excludeLimited ? ['==', 'limited', false] : null)
  }, [status, hotspots?.excludeLimited])
  useEffect(() => {
    if (status || !hotspots || !focusHotspot.current) return
    focusHotspot.current(hotspots.selected, hotspots.geometry)
    if (!hotspots.selected) reset.current()
  }, [status, hotspots?.selected, hotspots?.geometry])
  function close() {
    select(undefined)
    map.current?.getCanvas().focus({ preventScroll: true })
  }
  useEffect(() => {
    updateLayers.current?.highlight(selection?.row.id ?? '')
    if (!selection) return
    if (window.matchMedia('(max-width: 900px)').matches)
      container.current?.scrollIntoView({ block: 'start' })
    if (!visible[selection.row.profile]) select(undefined)
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [selection, visible])

  useEffect(() => {
    if (status) return
    if (explorer) updateLayers.current?.changeMetric(explorer.metric)
    else updateLayers.current?.filter(visible).catch(() => setError('Could not update the map.'))
  }, [visible, status, explorer?.metric])

  useEffect(() => {
    const element = container.current!
    let disposed = false
    let observer: ResizeObserver | undefined
    let districtRequested = false
    let national = true
    setError('')
    select(undefined)
    setMode('dots')
    setStatus('Loading boundaries…')

    async function start() {
      const [regions, all, names] = await Promise.all([boundaries('regions'), hotspots ? [] : centroids(), hotspots ? new globalThis.Map<string,string>() : districtNames()])
      const locations = explorer?.rows ?? (scope === 'PAK' ? all : all.filter(place => place.region === scope))
      const extent = district ? await boundaries('districts') : regions
      const focus = district || scope
      if (disposed) return
      const bounds = new LngLatBounds()
      for (const { geometry, properties } of extent.features) {
        if (focus !== 'PAK' && properties.shapeID !== focus) continue
        const rings = geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat()
        for (const ring of rings) {
          for (const [lng, lat] of ring) bounds.extend([lng, lat])
        }
      }
      if (bounds.isEmpty()) throw Error('Region boundary unavailable')
      const instance = new Map({
        container: element, attributionControl: false, renderWorldCopies: false, trackResize: false,
        fadeDuration: 0,
        dragRotate: false, pitchWithRotate: false, maxPitch: 0, maxZoom: 16,
        style: {
          version: 8,
          sources: { regions: { type: 'geojson', data: regions } },
          layers: [
            { id: 'background', type: 'background', paint: { 'background-color': '#DFE4EB' } },
            { id: 'land', source: 'regions', type: 'fill', paint: {
              'fill-color': scope === 'PAK' ? '#FAFBFD' : ['case', ['==', ['get','shapeID'], scope], '#FAFBFD', '#eaeef4'] } },
            { id: 'outlines', source: 'regions', type: 'line', paint: { 'line-color': '#74849f', 'line-width': 1.2 } },
            labels('regions', 0, districtZoom),
          ],
        },
      })
      map.current = instance
      instance.touchZoomRotate.disableRotation()
      instance.keyboard.disableRotation()
      instance.addControl(new ScaleControl({ maxWidth: 80 }), 'bottom-left')
      const mapTitle=element.closest('section')?.querySelector('h2')?.textContent || 'Network performance in Pakistan'
      instance.getCanvas().setAttribute('aria-label', mapTitle+'. Use arrow keys to pan and plus or minus to zoom.')
      reset.current = () => {
        const narrow = element.clientWidth < 500
        instance.fitBounds(bounds, {
          padding: { left: 18, right: narrow ? 58 : 18, top: 22, bottom: 34 },
          duration: 0,
        })
        national = true
      }
      reset.current()
      observer = new ResizeObserver(() => {
        const refit = national
        instance.resize()
        if (refit) reset.current()
      })
      observer.observe(element)
      instance.on('movestart', event => {
        if (event.originalEvent || 'controlZoom' in event) national = false
      })
      instance.on('idle', () => {
        const view = instance.getBounds()
        element.dataset.fullExtent = String(view.contains(bounds.getSouthWest()) && view.contains(bounds.getNorthEast()))
      })
      instance.on('error', event => {
        console.error(event.error)
        if (!disposed) setError('The map could not be displayed.')
      })
      instance.on('load', () => {
        if (disposed) return
        if (overlay) overlay.attach(instance)
        else if (hotspots) focusHotspot.current = addHotspots(instance, hotspots)
        else updateLayers.current = addPerformance(instance, locations, names, item => {
          select(item)
          instance.easeTo({ center: [item.row.lng, item.row.lat], duration: 200 }, { controlZoom: true })
        }, setMode, explorer)
        instance.once('idle', () => { if (!disposed) setStatus('') })
        const update = async () => {
          const zoom = instance.getZoom()
          setGrouped(zoom < individualZoom)
          element.dataset.zoom = String(zoom)
          if ((zoom < districtZoom && !district) || districtRequested) return
          districtRequested = true
          try {
            const districts = await boundaries('districts')
            if (disposed) return
            instance.addSource('districts', { type: 'geojson', data: districts })
            instance.addLayer({
              id: 'district-lines', type: 'line', source: 'districts', minzoom: district ? 0 : districtZoom,
              paint: { 'line-color': '#a7b2c5', 'line-width': 0.9 },
            }, 'outlines')
            if (district) instance.addLayer({
              id: 'district-focus', type: 'line', source: 'districts', filter: ['==','shapeID',district],
              paint: { 'line-color': '#304db5', 'line-width': 1.8 },
            }, 'analysed')
            instance.addLayer(labels('districts', districtZoom, 24), 'analysed')
          } catch {
            if (!disposed) setError('District boundaries could not be loaded.')
          }
        }
        instance.on('zoomend', update)
        void update()
      })
    }

    start().catch(() => {
      if (!disposed) setError('Unable to open the map. Check your connection and WebGL support.')
    })
    return () => {
      disposed = true
      observer?.disconnect()
      updateLayers.current = null
      focusHotspot.current = null
      map.current?.remove()
      map.current = null
    }
  }, [attempt, scope, explorer?.rows, district, hotspots?.rows, overlay?.attach])

  return <>
    {!explorer && !hotspots && !overlay && <div className="profile-controls" role="group" aria-label="Visible areas">
      {(Object.keys(profiles) as (keyof Visibility)[]).map(key =>
        <label key={key}>
          <input type="checkbox" checked={visible[key]} onChange={() => setVisible(old => ({ ...old, [key]: !old[key] }))} />
          <span style={{ background: profiles[key].color }} />{profiles[key].name}
        </label>)}
    </div>}
    {hotspots?.geometry && <div className="profile-controls">
      <label><input type="checkbox" checked={edges} onChange={e=>setEdges(e.target.checked)}/>Show tile boundaries</label>
      <span>Hover or tap a tile to see its ID, area and test count.</span>
    </div>}
    <div className="map-inspection">
    <MapContainer>
    <div className="map-canvas" ref={container} />
    {!status && !error && !Object.values(visible).some(Boolean) &&
      <p className="map-message" role="status">Select a category to show areas.</p>}
    {!status && <div className="map-tools" role="group" aria-label="Map controls">
      <button aria-label="Zoom in" title="Zoom in" onClick={() => map.current?.zoomIn({}, { controlZoom: true })}><Plus size={19} /></button>
      <button aria-label="Zoom out" title="Zoom out" onClick={() => map.current?.zoomOut({}, { controlZoom: true })}><Minus size={19} /></button>
      <button aria-label={explorer || overlay ? 'Fit selected geography' : 'Reset to Pakistan'} title={explorer || overlay ? 'Fit selected geography' : 'Reset to Pakistan'} onClick={() => {
        select(undefined)
        if (overlay) resetScope()
        if (hotspots?.selected || (!overlay && !explorer && scope !== 'PAK')) resetScope()
        else reset.current()
      }}><Maximize size={17} /></button>
    </div>}
    {error ? <p className="map-message" role="alert">{error}
      <button onClick={() => setAttempt(n => n + 1)}>Try again</button></p>
      : status && <p className="map-message" role="status">{status}</p>}
    <span className="map-source">Boundaries · geoBoundaries</span>
    </MapContainer>
    {selection && <LocationPanel key={selection.row.id} item={selection} close={close}
      zoom={mode === 'dots' ? () => map.current?.easeTo({
        center: [selection.row.lng, selection.row.lat], zoom: 13, duration: 350,
      }, { controlZoom: true }) : undefined} />}
    </div>
    <div className="map-key" aria-live="polite">
      {explorer && <Legend view={explorer} grouped={grouped} />}
      {overlay ? overlay.legend : hotspots ? hotspots.geometry ? <span>Blue tiles show the measured footprint of {hotspots.selected?.hotspot_id}. Gaps are outside this hotspot.</span>
        : <><span>● 10 or more areas { !hotspots.excludeLimited && '　○ Fewer than 10' }</span>
          <span>Each circle is one hotspot. Zoom in to separate nearby markers.</span></>
      : mode === 'areas' ? <span>Select a measured tile to inspect its area. Blank areas have no visible measurements.</span>
      : mode === 'loading' ? <span>Loading measured footprints…</span>
      : mode === 'failed' ? <span>Showing dots. Footprints unavailable. <button onClick={() => updateLayers.current?.refresh()}>Retry</button></span>
      : explorer ? <span>{grouped ? 'Select a group to zoom in.' : 'Select an area to inspect it.'}</span>
      : grouped && visible.higher && visible.lower ? <>
        <span>Lower performance share</span>
        <div className="share-scale">{colors.map((color, i) =>
          <span key={color}><i style={{ background: color }} />{i * 20}–{(i + 1) * 20}%</span>)}</div>
        <span>Larger circles group more areas. Select a group to zoom in.</span>
      </> : <span>{grouped ? 'Circles group areas in the selected categories.' : 'Each dot represents one measured area.'}</span>}
    </div>
  </>
}

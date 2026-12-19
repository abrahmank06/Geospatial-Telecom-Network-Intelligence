import type { Map as MapView, GeoJSONSource } from 'maplibre-gl'
import { chunkIndex, districtFootprints, records, type centroids } from './data'
import type { Visibility } from './performance'
import { placeColors, type Scales } from './metrics'

export type Place = Awaited<ReturnType<typeof centroids>>[number]
export type Mode = 'dots' | 'loading' | 'areas' | 'failed'
export const areaZoom = 12

export function addFootprints(map: MapView, places: Map<string, Place>, palette: Record<keyof Visibility, { color: string }>, report: (mode: Mode) => void, scales?: Scales) {
  let current = 0
  let loaded = ''
  let removed = false
  let mode: Mode = 'dots'
  let visible: Visibility = { higher: true, lower: true, insufficient: false }
  let lookup: Map<string, string> | undefined
  map.addSource('tiles', { type: 'geojson', tolerance: 0, maxzoom: 16,
    data: { type: 'FeatureCollection', features: [] } })
  map.addLayer({ id: 'measured', source: 'tiles', type: 'fill', minzoom: areaZoom,
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.78, 'fill-outline-color': '#ffffff' } })
  map.addLayer({ id: 'chosen', source: 'tiles', type: 'line', minzoom: areaZoom,
    filter: ['==', 'key', ''], paint: { 'line-color': '#304DB5', 'line-width': 3 } })

  function display(next: Mode) {
    if (removed) return
    mode = next
    report(next)
    const areas = mode === 'areas'
    for (const layer of ['measured', 'chosen'])
      map.setLayoutProperty(layer, 'visibility', areas ? 'visible' : 'none')
    for (const layer of ['analysed', 'group-counts', 'insufficient']) {
      if (map.getLayer(layer)) map.setLayoutProperty(layer, 'visibility',
        areas || (layer === 'insufficient' && !visible.insufficient) ? 'none' : 'visible')
    }
  }

  async function refresh() {
    const version = ++current
    if (map.getZoom() < areaZoom) return display('dots')
    try {
      const bounds = map.getBounds()
      const chunks = (await chunkIndex()).filter(({ bbox: [w,s,e,n] }) =>
        bounds.getWest() <= e && bounds.getEast() >= w && bounds.getNorth() >= s && bounds.getSouth() <= n)
      if (version !== current) return
      const signature = JSON.stringify(chunks.map(c => c.district_id))
      if (loaded === signature) return display('areas')
      display('loading')
      const [children, collections] = await Promise.all([
        chunks.length ? records('children') : [],
        Promise.all(chunks.map(c => districtFootprints(c.district_id))),
      ])
      if (version !== current) return
      if (children.length && !lookup) lookup = new Map(children.map(c => [c.source_quadkey, c.adaptive_key]))
      const features = collections.flatMap(collection => collection.features.flatMap(feature => {
        const key = lookup?.get(feature.properties.source_quadkey)
        if (!key) throw Error('Missing footprint parent')
        const place = places.get(key)
        if (!place) return [] // Intersecting chunks can include neighbouring regions.
        return { ...feature, properties: { ...feature.properties, key: place.id, category: place.profile,
          ...(scales ? placeColors(place, scales) : {}),
          color: palette[place.profile].color } }
      }))
      loaded = ''
      await map.getSource<GeoJSONSource>('tiles')!.setData({ type: 'FeatureCollection', features })
      if (version !== current) return
      loaded = signature
      display('areas')
    } catch {
      if (version === current) display('failed')
    }
  }

  map.on('moveend', refresh)
  map.on('remove', () => { removed = true; current++ })
  return {
    refresh,
    filter(next: Visibility) {
      visible = next
      map.setFilter('measured', ['in', ['get', 'category'], ['literal', Object.keys(next).filter(k => next[k as keyof Visibility])]])
      display(mode)
    },
    highlight(key: string) {
      map.setFilter('chosen', ['==', 'key', key])
    },
  }
}

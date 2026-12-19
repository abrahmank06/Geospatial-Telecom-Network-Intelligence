import { Popup, type GeoJSONSource, type Map as MapView, type MapMouseEvent } from 'maplibre-gl'
import type { FeatureCollection, Point } from 'geojson'
import type { centroids } from './data'
import { explorerPoints, metrics, unit, type ExplorerMap, type Metric } from './metrics'
import { addFootprints, type Mode, type Place } from './footprints'
export type Selection = { row: Place; district: string }

export const colors = ['#328579', '#80b2a4', '#dcc8ad', '#d6906f', '#bd5b43']
export const profiles = {
  higher: { name: 'Higher performance', color: colors[0] },
  lower: { name: 'Lower performance', color: colors[4] },
  insufficient: { name: 'Insufficient measurements', color: '#8995a8' },
}
export type Visibility = Record<keyof typeof profiles, boolean>
export const individualZoom = 10
type Locations = Awaited<ReturnType<typeof centroids>>

function points(rows: Locations): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: rows.map(row => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [row.lng, row.lat] },
      properties: { key: row.id, lower: Number(row.profile === 'lower') },
    })),
  }
}

function breakdown(total: number, low: number) {
  const line = (name: string, count: number) =>
    name + '   ' + count.toLocaleString('en-US') + ' (' + (100 * count / total).toFixed(1) + '%)'
  return [total.toLocaleString('en-US') + ' analysed locations', line('Lower', low), line('Higher', total - low)]
}

export function addPerformance(map: MapView, locations: Locations, names: Map<string, string>,
  select: (item: Selection) => void, report: (mode: Mode) => void, explorer?: ExplorerMap) {
  let metric = explorer?.metric
  const level = () => Math.min(individualZoom, Math.floor(map.getZoom()))
  let lastZoom = level()
  const byKey = new Map(locations.map(row => [row.id, row]))
  const analysed = locations.filter(row => row.profile !== 'insufficient')
  const options = { cluster: true, clusterRadius: 24, clusterMaxZoom: individualZoom - 1 }
  const popup = new Popup({ closeButton: false, offset: 14, className: 'performance-tip', focusAfterOpen: false })
  let selected: string | undefined
  let generation = 0
  function clear() {
    selected = undefined
    popup.remove()
    map.getCanvas().style.cursor = ''
  }

  // Keep the optional grey layer out of the performance numerator and denominator.
  function addSource(id: 'analysed' | 'insufficient', rows: Locations) {
    const grey = id === 'insufficient'
    map.addSource(id, explorer ? {
      type: 'geojson', data: explorerPoints(locations, lastZoom, explorer.scales),
    } : {
      type: 'geojson', data: points(rows), ...options,
      clusterProperties: { low: ['+', ['get', 'lower']] },
    })
    map.addLayer({
      id, source: id, type: 'circle',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['coalesce', ['get', 'point_count'], 1],
          1, 4, 2, 5, 25, 7, 100, 11, 500, 13, 2000, 17],
        'circle-color': metric ? ['get', metric] : grey ? profiles.insufficient.color : [
          'step', ['/', ['coalesce', ['get', 'low'], ['get', 'lower']], ['coalesce', ['get', 'point_count'], 1]],
          colors[0], 0.2, colors[1], 0.4, colors[2], 0.6, colors[3], 0.8, colors[4],
        ],
        'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1, 'circle-opacity': grey ? 0.82 : 1,
      },
    }, grey ? 'analysed' : undefined)
  }
  addSource('analysed', analysed)
  map.addLayer({
    id: 'group-counts', source: 'analysed', type: 'symbol',
    filter: ['>=', 'point_count', 300],
    layout: {
      'text-field': '{point_count_abbreviated}', 'text-font': ['Arial Bold'],
      'text-size': 10, 'text-padding': 3,
    },
    paint: { 'text-color': '#202638', 'text-halo-color': '#ffffff', 'text-halo-width': 1 },
  })

  const tiles = addFootprints(map, byKey, profiles, report, explorer?.scales)
  if (explorer) {
    map.setPaintProperty('measured', 'fill-color', ['get', explorer.metric])
    map.on('zoomend', () => {
      if (lastZoom === level()) return
      lastZoom = level()
      void map.getSource<GeoJSONSource>('analysed')?.setData(explorerPoints(locations, lastZoom, explorer.scales))
    })
  }
  function changeMetric(next: Metric) {
    if (metric === next) return
    clear()
    metric = next
    map.setPaintProperty('analysed', 'circle-color', ['get', next])
    map.setPaintProperty('measured', 'fill-color', ['get', next])
  }
  function inspect(event: MapMouseEvent) {
    const hit = map.queryRenderedFeatures(event.point, {
      layers: map.getLayer('insufficient') ? ['measured', 'analysed', 'insufficient'] : ['measured', 'analysed'],
    })[0]
    if (!hit) return clear()
    const p = hit.properties
    const center: [number, number] = hit.geometry.type === 'Point'
      ? [hit.geometry.coordinates[0], hit.geometry.coordinates[1]] : event.lngLat.toArray()
    const id = hit.source + (p.cluster ? ':' + p.cluster_id : p.key)
    if (event.type === 'click' && p.cluster) {
      const version = generation
      const source = map.getSource<GeoJSONSource>(hit.source)
      clear()
      if (explorer) {
        map.easeTo({ center, zoom: Math.min(10, level() + 2), duration: 300 }, { controlZoom: true })
        return
      }
      source?.getClusterExpansionZoom(p.cluster_id).then(zoom => {
        if (generation === version) map.easeTo({ center, zoom, duration: 320 }, { controlZoom: true })
      }).catch(clear)
      return
    }
    if (event.type === 'click') {
      const row = byKey.get(p.key)
      clear()
      if (row) select({ row, district: names.get(row.district) ?? 'District unavailable' })
      return
    }
    if (selected === id && popup.isOpen()) return
    selected = id
    let lines: string[]
    if (p.cluster) {
      if (metric) {
        lines = [p.point_count.toLocaleString('en-US') + ' locations']
        if (metric === 'profile') {
          if (p.eligible) lines.push(...breakdown(p.eligible, p.low))
          if (p.eligible < p.point_count) lines.push((p.point_count - p.eligible) + ' insufficient')
        } else if (metric === 'reliability') {
          lines.push(p.eligible + ' meet Low or above (' + (100*p.eligible/p.point_count).toFixed(1) + '%)')
        } else lines.push('Median ' + metrics[metric].toLowerCase() + '   ' + p[metric+'Value'].toFixed(2) + ' ' + unit(metric))
      } else lines = hit.source === 'insufficient'
        ? [p.point_count.toLocaleString('en-US') + ' locations', 'Insufficient measurements']
        : breakdown(p.point_count, p.low)
      lines.push('Select to zoom in')
    } else {
      const row = byKey.get(p.key)
      if (!row) return clear()
      lines = [names.get(row.district) ?? 'District unavailable', profiles[row.profile].name,
        'Download   ' + row.down.toFixed(1) + ' Mbps', 'Upload   ' + row.up.toFixed(1) + ' Mbps',
        'Latency   ' + row.latency.toFixed(1) + ' ms', 'Measurement reliability   ' + row.reliability]
    }
    const content = document.createElement('div')
    lines.forEach((line, i) => {
      const label = document.createElement(i ? 'div' : 'strong')
      label.textContent = line
      content.append(label)
    })
    map.getCanvas().style.cursor = 'pointer'
    popup.setLngLat(center).setDOMContent(content).addTo(map)
  }

  map.on('mousemove', inspect)
  map.on('click', inspect)
  map.on('mouseout', clear)
  map.on('movestart', clear)
  map.on('remove', () => { generation++ })
  let previous = { higher: true, lower: true }
  async function filter(visible: Visibility) {
    generation++
    clear()
    if (visible.insufficient && !map.getLayer('insufficient')) {
      addSource('insufficient', locations.filter(row => row.profile === 'insufficient'))
    }
    tiles.filter(visible)
    if (previous.higher !== visible.higher || previous.lower !== visible.lower) {
      previous = visible
      const filtered = analysed.filter(row => visible[row.profile])
      await map.getSource<GeoJSONSource>('analysed')?.setData(points(filtered))
    }
  }
  return { ...tiles, filter, changeMetric }
}

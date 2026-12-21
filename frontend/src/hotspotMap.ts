import { LngLatBounds, Popup, type GeoJSONSource, type Map as MapView } from 'maplibre-gl'
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { districtFootprints, records, districtNames, type Hotspot } from './data'

export const support = (h: Hotspot) => h.distinct_parents_low + h.distinct_parents_moderate + h.distinct_parents_higher
export type Catalogue = 'primary' | 'exploratory'
export type Footprint = FeatureCollection<Polygon | MultiPolygon, { source_quadkey:string; area:string; tests:number }>
export type HotspotView = {
  excludeLimited: boolean
  rows: Hotspot[]; choose: (id:string) => void; selected?: Hotspot; geometry?: Footprint
}
export async function members(h: Hotspot) {
  const primary = h.hotspot_id.startsWith('D-')
  const key = primary ? 'd_hotspot_id' : 'e_hotspot_id'
  const [children,names] = await Promise.all([records('children'), districtNames()])
  const tiles = children.filter(c => c[key] === h.hotspot_id)
  const ids = new Map(tiles.map(t=>[t.source_quadkey,t]))
  if (tiles.length !== h.original_measured_tiles || ids.size !== tiles.length ||
    new Set(tiles.map(t=>t.adaptive_key)).size !== support(h)) throw Error('Incomplete membership')
  const districts = [...new Set(tiles.map(t=>t.district_id))]
  const chunks = await Promise.all(districts.map(districtFootprints))
  const features:Footprint['features']=[]
  for(const chunk of chunks) for(const feature of chunk.features){
    const key=feature.properties.source_quadkey
    const tile=ids.get(key)
    if(!tile)continue
    features.push({...feature,properties:{source_quadkey:key,area:tile.adaptive_key,tests:tile.tests}})
    ids.delete(key)
  }
  if (ids.size) throw Error('Incomplete footprint')
  const geometry: Footprint = { type:'FeatureCollection', features }
  return { tiles, geometry, districts: districts.map(id=>names.get(id) ?? id).sort() }
}

export function addHotspots(map: MapView, view: HotspotView) {
  const popup = new Popup({ closeButton:false, closeOnClick:false, offset:12, focusAfterOpen:false, className:'performance-tip' })
  const empty: Footprint = { type:'FeatureCollection',features:[] }
  map.addSource('members',{type:'geojson', data:empty, tolerance:0, maxzoom:16})
  map.addLayer({id:'member-tiles',type:'fill',source:'members',paint:{
    'fill-color':'#304db5','fill-opacity':0.82,'fill-outline-color':'#304db5',
  }})
  map.addLayer({id:'tile-edges',type:'line',source:'members',paint:{
    'line-color':'#ffffff','line-width':['interpolate',['linear'],['zoom'],7,0.3,11,1.4,15,2],
  }})
  map.addSource('hotspots',{ type:'geojson',
    data:{type:'FeatureCollection',features:view.rows.map(h=>({
    type:'Feature', geometry:{type:'Point',coordinates:[h.centroid_lon,h.centroid_lat]},
    properties:{ id:h.hotspot_id, n:support(h), limited:h.support_warning_lt10 },
  }))} })
  map.addLayer({id:'analysed',type:'circle',source:'hotspots',paint:{
    'circle-radius':['interpolate',['linear'],['zoom'],
      4,['interpolate',['linear'],['get','n'],5,3,100,5,500,7],
      9,['interpolate',['linear'],['get','n'],5,6,100,10,500,15]],
    'circle-color':['case',['get','limited'],'#ffffff','#304db5'],
    'circle-stroke-color':'#304db5','circle-stroke-width':1.3,'circle-opacity':0.94,
  }})
  let pinned=false
  function clear() { pinned=false; popup.remove(); map.getCanvas().style.cursor='' }
  map.on('click',clear)
  for(const event of ['mousemove','click'] as const)map.on(event,'member-tiles',e=>{
    const tile=e.features?.[0]?.properties
    if(!tile)return
    pinned=event==='click'
    map.getCanvas().style.cursor='pointer'
    popup.setLngLat(e.lngLat).setText('Tile ID '+tile.source_quadkey+'\nArea ID '+tile.area+'\n'+tile.tests+' '+(tile.tests===1?'test':'tests')).addTo(map)
  })
  // Touch browsers send a synthetic mouseout immediately after tapping.
  map.on('mouseleave','member-tiles',()=>{
    map.getCanvas().style.cursor=''
    if(!pinned)clear()
  })
  map.on('mousemove','analysed',event=>{
    const p = event.features?.[0]?.properties
    if (!p) return
    map.getCanvas().style.cursor='pointer'
    popup.setLngLat(event.lngLat).setText(p.id+' · '+p.n+' areas'+(p.limited?' · Small sample':'')).addTo(map)
  })
  map.on('mouseleave','analysed',clear)
  map.on('movestart',clear)
  map.on('click','analysed',event=>{
    const hit=event.features?.[0]
    if(!hit || hit.geometry.type!=='Point') return
    clear()
    view.choose(hit.properties.id)
  })
  return (h?: Hotspot, geometry?: Footprint) => {
    clear()
    map.setLayoutProperty('analysed','visibility',geometry ? 'none':'visible')
    void map.getSource<GeoJSONSource>('members')?.setData(geometry ?? empty)
    if (!h) return
    if (!geometry) {
      map.jumpTo({center:[h.centroid_lon,h.centroid_lat],zoom:9},{controlZoom:true})
      return
    }
    const bounds = new LngLatBounds()
    for (const {geometry:g} of geometry.features) {
      const rings = g.type==='Polygon' ? g.coordinates : g.coordinates.flat()
      for (const ring of rings) for (const [lng,lat] of ring) bounds.extend([lng,lat])
    }
    map.fitBounds(bounds,{padding:{top:28,bottom:32,left:24,right:68},duration:0,maxZoom:14},{controlZoom:true})
  }
}

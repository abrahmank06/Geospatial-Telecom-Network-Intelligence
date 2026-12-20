import { useCallback, useEffect, useState } from 'react'
import { Popup, type Map as MapView, type GeoJSONSource } from 'maplibre-gl'
import { chunkIndex, districtFootprints, records } from './data'
import { groups, labels, palette, type Flagged, type Focus } from './anomalies'
import PakistanMap from './PakistanMap'

function useFootprints(map: MapView | null, enabled: boolean) {
  const [state, setState] = useState('')
  const [attempt,retry] = useState(0)
  useEffect(()=>{
    if(!map || !enabled) return
    let version=0
    let last=''
    let keys:Set<string> | undefined
    const districts=new Set<string>()
    async function refresh() {
      if(!map) return
      const token=++version
      try {
        setState('Loading measured hotspot areas…')
        const bounds=map.getBounds()
        const [chunks,children]=await Promise.all([chunkIndex(),records('children')])
        if(token!==version) return
        if(!keys) {
          keys=new Set<string>()
          for(const t of children) if(t.d_hotspot_id) {
            keys.add(t.source_quadkey)
            districts.add(t.district_id)
          }
        }
        const ids=chunks.filter(({district_id,bbox:[w,s,e,n]})=>districts.has(district_id) && w<=bounds.getEast() && e>=bounds.getWest()
          && s<=bounds.getNorth() && n>=bounds.getSouth()).map(c=>c.district_id)
        const signature=JSON.stringify(ids)
        if(signature!==last) {
          const parts=await Promise.all(ids.map(districtFootprints))
          if(token!==version) return
          const features=parts.flatMap(c=>c.features.filter(f=>keys!.has(f.properties.source_quadkey)))
          last=''
          await map.getSource<GeoJSONSource>('primary-areas')!.setData({type:'FeatureCollection',features})
          if(token!==version) return
          last=signature
        }
        map.setLayoutProperty('primary-areas','visibility','visible')
        setState('')
      } catch {
        if(token===version) {
          map.setLayoutProperty('primary-areas','visibility','none')
          setState('failed')
        }
      }
    }
    let removed=false
    const stop=()=>{version++;removed=true}
    map.on('remove',stop)
    map.on('moveend',refresh)
    void refresh()
    return ()=>{
      version++
      if(removed) return
      map.off('remove',stop)
      map.off('moveend',refresh)
      map.setLayoutProperty('primary-areas','visibility','none')
    }
  },[map,enabled,attempt])
  return enabled && state ? <span role="status">{state==='failed' ? <>Hotspot areas unavailable. <button onClick={()=>retry(n=>n+1)}>Retry</button></> : state}</span> : null
}

type Props = {rows:Flagged[]; selected?:Flagged; select:(r:Flagged)=>void; clearSelection:()=>void; region:string; district:string; focus:Focus}
export function AnomalyMap({rows,selected,select,clearSelection,region,district,focus}:Props) {
  const [map,setMap]=useState<MapView|null>(null)
  const [overlay,toggle]=useState(false)
  const status=useFootprints(map,overlay)
  const attach=useCallback((m:MapView)=>{
    const index=new Map(rows.map(r=>[r.id,r]))
    m.addSource('primary-areas',{type:'geojson',tolerance:0,data:{type:'FeatureCollection',features:[]}})
    m.addLayer({id:'primary-areas',source:'primary-areas',type:'fill',layout:{visibility:'none'},
      paint:{'fill-color':'#304db5','fill-opacity':0.35,'fill-outline-color':'#304db5'}})
    m.addSource('events',{type:'geojson',data:{type:'FeatureCollection',features:rows.map(r=>({
      type:'Feature',geometry:{type:'Point',coordinates:[r.lng,r.lat]},properties:{id:r.id,color:palette[r.kind]}
    }))}})
    m.addLayer({id:'analysed',source:'events',type:'circle',paint:{
      'circle-radius':['interpolate',['linear'],['zoom'],4,3.5,10,7],
      'circle-color':['get','color'],'circle-stroke-color':'white','circle-stroke-width':1,'circle-opacity':0.9,
    }})
    m.addLayer({id:'linked',source:'events',type:'circle',filter:['==','id',''],paint:{
      'circle-color':['get','color'],'circle-radius':9,'circle-stroke-width':3,'circle-stroke-color':'#202638',
    }})
    const popup=new Popup({closeButton:false,offset:12,focusAfterOpen:false,className:'performance-tip'})
    function clear(){popup.remove();m.getCanvas().style.cursor=''}
    m.on('mousemove','analysed',e=>{
      const row=index.get(e.features?.[0]?.properties.id)
      if(!row) return
      m.getCanvas().style.cursor='pointer'
      popup.setLngLat([row.lng,row.lat]).setText(row.name+' · '+labels[row.kind]+' · '+row.down.toFixed(1)+' Mbps down').addTo(m)
    })
    m.on('mouseleave','analysed',clear)
    m.on('movestart',clear)
    m.on('click','analysed',e=>{
      const row=index.get(e.features?.[0]?.properties.id)
      if(row){clear();select(row)}
    })
    setMap(m)
  },[rows,select])
  useEffect(()=>{
    if(!map) return
    map.setFilter('linked',['==','id',selected?.id??''])
    if(selected) map.easeTo({center:[selected.lng,selected.lat],zoom:Math.max(10,map.getZoom()),duration:260},{controlZoom:true})
  },[map,selected])
  return <>
    <div className="profile-controls anomaly-key">
      {groups(focus).map(k=><span key={k}><i style={{background:palette[k]}}/>{labels[k]}</span>)}
      <label><input type="checkbox" checked={overlay} onChange={e=>toggle(e.target.checked)}/>Primary hotspot areas</label>
      {status}
    </div>
    <PakistanMap scope={region} resetScope={clearSelection} overlay={{attach,district,legend:<span>
      Select a location to compare its measurements. {overlay && 'Blue areas show measured hotspot tiles. Zoom in for detail.'}
    </span>}}/>
  </>
}

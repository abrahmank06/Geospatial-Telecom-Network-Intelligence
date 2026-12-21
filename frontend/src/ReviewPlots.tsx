import { useCallback, useEffect, useRef, useState } from 'react'
import { Popup, type Map as MapView } from 'maplibre-gl'
import { init, use } from 'echarts/core'
import { ScatterChart } from 'echarts/charts'
import { MarkLineComponent, GridComponent, TooltipComponent, DataZoomComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import PakistanMap from './PakistanMap'
import { fmt, trade, categories, severityCutoff, type Screened } from './investigation'
import { Section } from './ui'

use([ScatterChart,MarkLineComponent,GridComponent,TooltipComponent,DataZoomComponent,CanvasRenderer])
const priority=(r:Screened)=>r.category==='candidate'?2:r.category==='targeted'?1:0
type Props={hot:boolean;cutoff:number;rows:Screened[];ids:string[];toggle:(id:string)=>void;highlight:boolean}
function Bubbles({rows,ids,toggle,highlight,cutoff,hot}:Props){
  const host=useRef<HTMLDivElement>(null)
  const plot=useRef<ReturnType<typeof init>|null>(null)
  useEffect(()=>{
    const chart=init(host.current!)
    plot.current=chart
    const observer=new ResizeObserver(()=>chart.resize())
    observer.observe(host.current!)
    chart.on('click',p=>{if(Array.isArray(p.value))toggle(String(p.value[2]))})
    return ()=>{observer.disconnect();chart.dispose()}
  },[toggle])
  useEffect(()=>{
    const points=rows.filter(r=>r.population!==null).sort((a,b)=>priority(a)-priority(b)||b.tests-a.tests)
    const data=(r:Screened)=>({value:[r.severity,r.population,r.id],name:r.name,
      symbolSize:Math.min(23,5+Math.sqrt(r.tests)*0.55),itemStyle:{color:categories[r.category].color,opacity:priority(r)?0.95:0.48},
      tooltip:{formatter:()=>[r.name,r.id,categories[r.category].label,'Severity '+r.severity.toFixed(1),fmt(r.population)+' residents',fmt(r.tests)+' tests'].join('\n')}})
    plot.current!.setOption({animation:false,tooltip:{renderMode:'richText',confine:true},
      grid:{left:8,right:24,bottom:86,top:36,containLabel:true},
      xAxis:{type:'value',min:hot?50:0,max:100,axisLabel:{margin:20},name:'Performance severity →',nameLocation:'middle',nameGap:40},
      yAxis:{type:hot?'log':'value',min:hot?1000:0,max:hot?10000000:({max}:{max:number})=>Math.ceil(Math.max(max,cutoff)*1.12/1000)*1000,name:'Estimated residents',nameLocation:'end',nameTextStyle:{align:'left'},axisLabel:{formatter:(v:number)=>v>=1000000?v/1000000+'M':v>=1000?v/1000+'k':v}},
      dataZoom:[{type:'slider',bottom:4,height:16},{type:'inside',zoomOnMouseWheel:'ctrl'}],
      series:[{id:'points',type:'scatter',progressive:0,markLine:{silent:true,symbol:'none',label:{show:false},lineStyle:{color:'#263c66',type:'dashed'},data:[{xAxis:severityCutoff},{yAxis:cutoff}]},data:points.map(data)}]})
  },[rows,cutoff,hot])
  useEffect(()=>{
    const ring=(id:string,color:string,items:Screened[],width:number)=>({id,type:'scatter',silent:true,
      itemStyle:{color:'transparent',borderColor:color,borderWidth:width,opacity:1},
      data:items.filter(r=>r.population!==null).map(r=>({value:[r.severity,r.population],symbolSize:Math.min(23,5+Math.sqrt(r.tests)*0.55)+width*2}))})
    plot.current!.setOption({series:[ring('front','#007464',highlight?rows.filter(trade):[],2),ring('selected','#161e37',rows.filter(r=>ids.includes(r.id)),4)]})
  },[rows,ids,highlight])
  return <div ref={host} className="review-scatter" role="img" aria-label="Severity and estimated residents. Select points or use the results table below."/>
}

export function ReviewPlots(props:Props & {district:string;region:string;clear:()=>void;change:()=>void}){
  const {rows,toggle,highlight,ids,district,region,clear,hot,change}=props
  const [map,setMap]=useState<MapView|null>(null)
  const attach=useCallback((m:MapView)=>{
    m.addSource('review',{type:'geojson',data:{type:'FeatureCollection',features:rows.map(r=>({
      type:'Feature',geometry:{type:'Point',coordinates:[r.lng,r.lat]},properties:{id:r.id,priority:priority(r),label:categories[r.category].label,color:categories[r.category].color,front:trade(r),name:r.name}
    }))}})
    m.addLayer({id:'analysed',source:'review',type:'circle',layout:{'circle-sort-key':['get','priority']},paint:{'circle-radius':['interpolate',['linear'],['zoom'],4,['+',3,['*',2,['get','priority']]],10,['+',7,['get','priority']]],
      'circle-color':['get','color'],'circle-stroke-color':'white','circle-stroke-width':0.7}})
    for(const layer of ['front','selected'])m.addLayer({id:layer,source:'review',type:'circle',filter:['==','id',''],
      paint:{'circle-radius':layer==='front'?8:11,'circle-color':'transparent','circle-stroke-width':3,
      'circle-stroke-color':layer==='front'?'#007464':'#161e37'}})
    const tip=new Popup({closeButton:false,focusAfterOpen:false,offset:10})
    m.on('mousemove','analysed',e=>{
      const p=e.features?.[0]?.properties
      if(p)tip.setLngLat(e.lngLat).setText(p.name+' · '+p.id+' · '+p.label).addTo(m)
      m.getCanvas().style.cursor='pointer'
    })
    m.on('mouseleave','analysed',()=>{tip.remove();m.getCanvas().style.cursor=''})
    m.on('movestart',()=>tip.remove())
    m.on('click','analysed',e=>{const id=e.features?.[0]?.properties.id;if(id)toggle(id)})
    setMap(m)
  },[rows,toggle])
  useEffect(()=>{
    if(!map)return
    map.setFilter('selected',['in',['get','id'],['literal',ids]])
    map.setFilter('front',['==','front',highlight?true:''])
  },[map,ids,highlight])
  return <>
    <div className="review-key">
      <label><input type="checkbox" checked={highlight} onChange={change}/> Highlight trade-offs</label>
      {highlight&&<span><i className="trade-ring" aria-hidden/>{fmt(rows.filter(trade).length)} on the national frontier</span>}
    </div>
    <div className="review-grid">
      <Section title={hot?'Hotspot centres':'Area map'}>
        <PakistanMap scope={region} resetScope={clear} overlay={{district,attach,legend:<span>Select dots to compare. Fit the map to clear selections.</span>}}/>
      </Section>
      <Section title="Investment opportunity matrix">
        <Bubbles {...props}/>
        <p>The upper right shows severe performance problems in more populated areas. Dashed lines mark severity {severityCutoff} and about {fmt(props.cutoff)} residents. Red marks shortlist candidates. Purple means further testing is required. Larger bubbles mean more tests. {hot?'Each step up represents 10 times as many residents.':'Unknown populations are omitted.'}</p>
        {highlight&&<p>Green rings highlight trade-offs. No other result in the national group is higher on one axis and at least as high on the other. Filtering keeps that national comparison.</p>}
      </Section>
    </div>
  </>
}

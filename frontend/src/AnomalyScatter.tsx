import { useEffect, useRef, useState } from 'react'
import { init, use } from 'echarts/core'
import { ScatterChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, DataZoomComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { records } from './data'
import { labels, palette, kinds, flagged, type Observation, type Flagged } from './anomalies'
import { metrics, numeric, unit, type Numeric } from './metrics'
import { ChartContainer } from './ui'

use([ScatterChart, GridComponent, TooltipComponent, DataZoomComponent, CanvasRenderer])
const axisName=(k:Numeric)=>metrics[k]+' ('+unit(k)+')'
export default function AnomalyScatter({rows,selected,select}:{
  rows:Observation[];selected?:Flagged;select:(r:Flagged)=>void
}) {
  const [x,setX]=useState<Numeric>('down')
  const [y,setY]=useState<Numeric>('up')
  const [size,toggle]=useState(false)
  const [populations,setPopulations]=useState<Map<string,number|null>>()
  const [failed,fail]=useState(false)
  const host=useRef<HTMLDivElement>(null)
  const chart=useRef<ReturnType<typeof init>|null>(null)
  useEffect(()=>{
    if(!size || populations) return
    let active=true
    records('units').then(units=>{
      if(active) setPopulations(new Map(units.map(r=>[r.quadkey,r.population])))
    }).catch(()=>{if(active){fail(true);toggle(false)}})
    return ()=>{active=false}
  },[size,populations])
  useEffect(()=>{
    const plot=init(host.current!)
    chart.current=plot
    const observer=new ResizeObserver(()=>plot.resize())
    observer.observe(host.current!)
    return ()=>{observer.disconnect();plot.dispose();chart.current=null}
  },[])
  useEffect(()=>{
    const plot=chart.current!
    const byId=new Map(rows.map(r=>[r.id,r]))
    const axis=(k:Numeric)=>({type:'value',name:axisName(k),nameLocation:'middle',nameGap:30,
      nameTextStyle:{color:'#525e73'},axisLabel:{fontSize:10},splitLine:{lineStyle:{color:'#e8ebf2'}}})
    const series=(['Typical',...kinds] as const).map((kind,i)=>{
      const background=kind==='Typical'
      return {type:'scatter',name:labels[kind],id:kind,silent:background,
        symbol:['circle','triangle','diamond','circle'][i],z:i+2,
        itemStyle:{color:palette[kind],opacity:background?0.22:0.85},
        large:background,largeThreshold:500,progressive:0,
        data:rows.filter(r=>r.kind===kind).map(r=>{
          const value=[r[x],r[y],r.id]
          if(background) return value
          const pop=size ? populations?.get(r.id) : undefined
          return {value,symbolSize:pop==null?9:Math.min(32,5+Math.sqrt(pop)/9)}
        }),symbolSize:background?3:9}
    })
    plot.setOption({
      animation:false,grid:{left:52,top:14,right:22,bottom:51},
      xAxis:axis(x),yAxis:axis(y),
      tooltip:{renderMode:'richText',confine:true,formatter:(p:{value:unknown[]})=>{
        const row=byId.get(String(p.value[2]))
        if(!row) return ''
        const pop=populations?.get(row.id)
        return [row.name+' · '+labels[row.kind],...[x,y].map(k=>metrics[k]+'  '+row[k].toFixed(2)+' '+unit(k)),
          size ? 'Estimated residents  '+(pop==null?'Unavailable':Math.round(pop).toLocaleString('en-US')) : 'Select to compare'].join('\n')
      }},
      dataZoom:[{type:'inside',xAxisIndex:0,filterMode:'none'},{type:'inside',yAxisIndex:0,filterMode:'none'}],
      series:[...series,{id:'selection',type:'scatter',silent:true,data:[],z:9,symbolSize:23,
        itemStyle:{color:'transparent',borderColor:'#202638',borderWidth:2}}],
    },true)
    plot.on('click',p=>{
      const row=byId.get(String((p.value as unknown[])[2]))
      if(row && flagged(row)) select(row)
    })
    return ()=>{plot.off('click')}
  },[rows,x,y,size,populations,select])
  useEffect(()=>{
    chart.current?.setOption({series:[{id:'selection',data:selected?[[selected[x],selected[y]]]:[]}]})
  },[selected,x,y,rows,size,populations])
  return <ChartContainer title="How measurements compare">
    <div className="scatter-controls">
      {(['Horizontal','Vertical'] as const).map((title,i)=><label key={title}>{title}
        <select value={i?y:x} onChange={e=>{
          const value=e.target.value as Numeric
          if(i){if(value===x)setX(y);setY(value)}
          else {if(value===y)setY(x);setX(value)}
        }}>{numeric.map(key=><option key={key} value={key}>{metrics[key]}</option>)}</select>
      </label>)}
      <button onClick={()=>chart.current?.dispatchAction({type:'dataZoom',start:0,end:100})}>Reset zoom</button>
    </div>
    <div ref={host} className="anomaly-scatter" role="img" aria-label={axisName(x)+' versus '+axisName(y)+'. Select an unusual location in the table for exact values.'}/>
    <div className="scatter-controls">
      <label><input type="checkbox" checked={size} onChange={e=>{fail(false);toggle(e.target.checked)}}/> Size unusual markers by estimated residents</label>
      {size&&!populations && <span role="status">Loading estimates…</span>}
      {failed && <span role="alert">Estimates unavailable. Try checking again.</span>}
    </div>
    <p className="chart-note">Grey dots show unflagged locations. Select a coloured point to find it on the map. Scroll or pinch to zoom.
      {size && ' Larger markers represent more residents. Sizes are capped. Missing estimates use the default size.'}</p>
  </ChartContainer>
}

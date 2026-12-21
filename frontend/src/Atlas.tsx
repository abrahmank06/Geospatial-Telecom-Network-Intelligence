import {boundaries,manifest,overview} from './data'

declare const __OPENING_MAP__:{tests:number;cells:[number,number][]}
const opening=__OPENING_MAP__
export const project=(x:number,y:number)=>[32+x*29+(8-y)*6,50+y*23+(x-10)*4]
const lights=['','','']
for(const [key,n] of opening.cells){
  const [x,y]=project((Math.floor(key/1000)+0.5)/10,(key%1000+0.5)/10)
  lights[n<3?0:n<12?1:2]+='M'+Math.round(x)+' '+Math.round(y)+'l2.4 .34-.5 2-2.4-.34Z'
}

export async function loadAtlas(){
  const [release,[pak],regions]=await Promise.all([manifest(),overview(),boundaries('regions')])
  const outline=regions.features.map(({geometry:g})=>{
    const polygons=g.type==='Polygon'?[g.coordinates]:g.coordinates
    return polygons.flat().map(ring=>'M'+ring.map(([lon,lat])=>project(lon-60,38-lat).map(Math.round).join(',')).join('L')+'Z').join('')
  }).join('')
  return {outline,pak,tiles:release.assets.children.count,tests:opening.tests}
}

const sites=[[7,13.1,66],[7,7.8,86],[11.5,7.8,62],[13.1,4.3,98],[14.35,6.5,70]]
export function Atlas({outline}:{outline:string}){
  return <svg className="atlas" viewBox="0 0 620 440" role="img" aria-label="Pakistan with illuminated groups of measured tiles. Towers and arcs are illustrative.">
    <defs>
      <linearGradient id="terrain" x2="0.7" y2="1"><stop stopColor="#648cff"/><stop offset=".52" stopColor="#365ed3"/><stop offset="1" stopColor="#183992"/></linearGradient>
      <radialGradient id="halo"><stop stopColor="#8ffff0" stopOpacity=".9"/><stop offset="1" stopColor="#50efff" stopOpacity="0"/></radialGradient>
      <pattern id="atlas-grid" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="matrix(1 .14 -.25 .82 0 0)">
        <path d="M0 12V0H12" fill="none" stroke="#d3e9ff" strokeWidth=".55" opacity=".46"/>
      </pattern>
      <path id="land" d={outline} fillRule="evenodd" strokeLinejoin="round"/>
      <clipPath id="clip"><use href="#land"/></clipPath>
    </defs>
    <g strokeLinejoin="round">
      <use href="#land" y="35" fill="#0a194f" opacity=".58"/>
      {[24,16,8].map(y=><use key={y} href="#land" y={y} fill="#112c85" stroke="#5279df" strokeWidth="1"/>)}
      <use href="#land" fill="url(#terrain)" stroke="#aacaff" strokeWidth="1.6"/>
      <use href="#land" fill="url(#atlas-grid)"/>
      <g clipPath="url(#clip)">{lights.map((d,i)=><path key={i} d={d} fill={['#69c7f4','#8ffff0','#f6ffdf'][i]}/>)}</g>
    </g>
    {[[0,1],[0,2],[1,3],[2,4],[3,4]].map(([i,j])=>{
      const [x,y,h]=sites[i], [a,b,k]=sites[j]
      const [u,v]=project(x,y),[s,t]=project(a,b)
      return <path key={i+'-'+j} d={'M'+u+' '+(v-h)+' Q'+((u+s)/2-18)+' '+(Math.min(v-h,t-k)-65)+' '+s+' '+(t-k)}
        fill="none" stroke="#a3fff2" strokeWidth="1.4" strokeDasharray="3 5" opacity=".75"/>
    })}
    {sites.map(([x,y,h],i)=>{
      const [u,v]=project(x,y)
      return <g key={i} transform={'translate('+u+' '+v+')'}>
        <ellipse rx="42" ry="22" fill="url(#halo)"/>
        {[13,23].map(r=><ellipse key={r} rx={r} ry={r*.48} stroke="#9dfff5" fill="none" opacity=".85"/>)}
        <g transform={'scale('+h/85+')'} fill="none" stroke="#e6f5ff" strokeLinejoin="round">
          <path d="M-12 1 L0 -74 12 1 M-7 -26H7 M-5 -46H5 M0 -74V-85" strokeWidth="3"/>
          <path d="M-11 -2 7 -26 -5 -46 3 -57 M11 -2 -7 -26 5 -46 -3 -57" strokeWidth="1.6"/>
          <path d="M-6 -66H6 M-8 -72V-61 M8 -72V-61" strokeWidth="3"/>
        </g>
        <g transform={'translate(0 '+(-h)+')'}>
          <circle r="18" fill="url(#halo)"/><circle r="4" fill="#fff7c5"/>
          <circle className="signal" style={{animationDelay:i*.36+'s'}} r="12" stroke="#a3fff2" fill="none"/>
        </g>
      </g>
    })}
  </svg>
}

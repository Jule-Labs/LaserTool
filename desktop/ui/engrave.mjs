import {route,inside} from './usb-path.mjs'

// A reviewed line job has one fixed process, no raw G-code or serial operations.
export function engravingReview(plan,start,delivery=''){
 if(!['','contour'].includes(delivery))throw Error('Unknown engraving transfer mode.')
 if(!inside(start)||!plan?.rehearsalAllowed||plan.placement?.mode!=='bed')throw Error('Use absolute placement and resolve preview errors.')
 if(plan.paths.some(p=>p.cooling||p.programRun||p.layerRun))throw Error('Repeated jobs require Preview and GRBL export. USB trials support single runs only.')
 const strokes=plan.paths.filter(p=>p.kind!=='travel')
 if(!strokes.length)throw Error('No engraving lines.')
 const {speed:feed,power}=strokes[0].operation
 if(!Number.isInteger(feed)||feed<2400||feed>6000||!Number.isInteger(power)||power<1||power>10)
  throw Error('Trial range is 2400–6000 mm/min and 1–10% power, whole numbers.')
 for(const p of strokes){
  const o=p.operation
  if(p.kind!=='line'||!p.powered||o.kind!=='score'||o.passes!==1||o.airAssist||o.speed!==feed||o.power!==power||p.points.length<2)
   throw Error('Use one-pass score lines with matching settings and air assist off.')
 }
 const r=route('engrave',strokes,start,null,'bottom-left')
 let last=start,seconds=0,marked=0
 const segments=[],stops=[]
 let minimum=Infinity,short=0,count=0,length=0
 if(r.points.length>10000||r.length>10000)throw Error('Shorten this trial job.')
 for(const [i,p] of r.points.entries()){
  const d=Math.hypot(p[0]-last[0],p[1]-last[1])
  seconds+=60*d/(r.travel[i]?1800:feed)
  if(!r.travel[i]){
   if(d<.025)throw Error('Line below trial resolution.')
   marked+=d
   const ms=60000*d/feed
   minimum=Math.min(minimum,ms)
   if(ms<10)short++
   segments.push({a:last,b:p,ms})
   // Replicate the verified-groups split for comparison only.
   const parts=Math.ceil(d/9.99)
   for(let j=0;j<parts;j++){
    if(count===12||length+d/parts>9.99){
     stops.push(last.map((x,k)=>x+(p[k]-x)*j/parts))
     count=length=0
    }
    count++;length+=d/parts
   }
  }else{
   count=length=0
  }
  last=p
 }
 if(marked>3000)throw Error('Limit marked length to 3000 mm.')
 const points=r.points.slice(0,-1)
 const bounds=[0,1].map(k=>points.map(p=>p[k])).map(a=>Math.min(...a).toFixed(2)+'–'+Math.max(...a).toFixed(2))
 return {...r,quality:{segments,stops,short,minimum,marked},job:{...(delivery?{delivery}:{}),start:r.start,points:r.points,travel:r.travel,power,feed},
 summary:strokes.length+(strokes.length===1?' line · ':' lines · ')+power+'% · '+feed+' mm/min · '+Math.ceil(seconds)+' s nominal · X '+bounds[0]+' · Y '+bounds[1]+' mm · Returns to start'}
}

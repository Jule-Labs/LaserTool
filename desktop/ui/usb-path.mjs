export const inside=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=0&&p[0]<=400&&p[1]>=0&&p[1]<=415
export function route(mode,paths,start,reference,anchor){
 const points=[],travel=[]
 let l=Infinity,b=Infinity,r=-Infinity,t=-Infinity
 function push(x,y,move){
  if(points.length>=50000)throw Error('More than 50,000 points. Simplify the route.')
  if(!Number.isFinite(x)||!Number.isFinite(y))throw Error('Invalid XY point.')
  points.push([x,y]);travel.push(move)
  l=Math.min(l,x);r=Math.max(r,x);b=Math.min(b,y);t=Math.max(t,y)
 }
 for(const path of paths){
  for(const [i,p] of path.points.entries())push(p.x,p.y,!i||path.kind==='travel')
  if(path.closed&&path.points.length){
   const a=path.points[0],z=path.points.at(-1)
   if(a.x!==z.x||a.y!==z.y)push(a.x,a.y,false)
  }
 }
 if(points.length<2)throw Error('Select artwork to review.')
 if(mode==='frame'){
  points.length=travel.length=0
  push(l,b,true);push(r,b,false);push(r,t,false);push(l,t,false);push(l,b,false)
 }
 if(reference){
  const dx=reference[0]-(anchor.includes('left')?l:anchor.includes('right')?r:(l+r)/2)
  const dy=reference[1]-(anchor.includes('bottom')?b:anchor.includes('top')?t:(b+t)/2)
  for(const p of points){p[0]+=dx;p[1]+=dy}
 }
 if(mode!=='dry'){points.push([...start]);travel.push(true)}
 let length=0,last=start
 for(const p of points){
  for(let i=0;i<2;i++)p[i]=Math.round(p[i]*1000)/1000
  if(!inside(p))throw Error('Route outside bed at '+p.join(', ')+' mm. Change placement.')
  length+=Math.hypot(p[0]-last[0],p[1]-last[1]);last=p
 }
 if(!inside(start)||points.length>50000||length>100000||!length)throw Error('Invalid starting position, empty or oversized route.')
 return {mode,start:[...start],points,travel,length}
}

// A final transfer can be several hundred millimetres even with one target left.
export function progressPercent(done,total){
 if(!total||done<=0)return 0
 return done===total?100:Math.min(99,Math.round(100*done/total))
}

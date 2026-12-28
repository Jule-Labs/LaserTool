import { worldPoint, rotateGroups } from './project.mjs';
import { groupBounds, placement, translate } from './layout.mjs';
import { containsSegment, validateOutline } from './stock.mjs';

// Layout only. Convex envelopes deliberately reserve holes and concave recesses.
// This cannot certify a manufacturing toolpath; Preview remains authoritative.
const EPS = 1e-8;
const cross = (a,b,c) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
export function convexHull(points) {
  const p = points.map(({x,y})=>({x,y})).sort((a,b)=>a.x-b.x||a.y-b.y)
    .filter((a,i,all)=>!i||a.x!==all[i-1].x||a.y!==all[i-1].y);
  if(p.length<3)return p;
  const lower=[],upper=[];
  for(const a of p){while(lower.length>1&&cross(lower.at(-2),lower.at(-1),a)<=0)lower.pop();lower.push(a);}
  for(const a of [...p].reverse()){while(upper.length>1&&cross(upper.at(-2),upper.at(-1),a)<=0)upper.pop();upper.push(a);}
  return [...lower.slice(0,-1),...upper.slice(0,-1)];
}
function bounds(points){const b={minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity};for(const p of points){b.minX=Math.min(b.minX,p.x);b.minY=Math.min(b.minY,p.y);b.maxX=Math.max(b.maxX,p.x);b.maxY=Math.max(b.maxY,p.y);}return b;}
function rectangle(b){return [{x:b.minX,y:b.minY},{x:b.maxX,y:b.minY},{x:b.maxX,y:b.maxY},{x:b.minX,y:b.maxY}];}
// Circumscribed support polygon, never an inscribed simplification. Complex
// curves retain a conservative envelope while collision work stays bounded.
function boundedHull(points){
  const hull=convexHull(points),b=bounds(hull);
  if(hull.length<3)return rectangle({minX:b.minX-1e-6,minY:b.minY-1e-6,maxX:b.maxX+1e-6,maxY:b.maxY+1e-6});
  if(hull.length<=32)return hull;
  let polygon=rectangle(b);
  for(let i=0;i<32;i++){
    const nx=Math.cos(i*Math.PI/16),ny=Math.sin(i*Math.PI/16);
    let support=-Infinity;for(const p of hull)support=Math.max(support,p.x*nx+p.y*ny);
    support+=1e-9;
    const next=[];
    for(let j=0;j<polygon.length;j++){
      const a=polygon[j],z=polygon[(j+1)%polygon.length],da=a.x*nx+a.y*ny-support,dz=z.x*nx+z.y*ny-support;
      if(da<=0)next.push(a);
      if((da<=0)!==(dz<=0)){const t=da/(da-dz);next.push({x:a.x+t*(z.x-a.x),y:a.y+t*(z.y-a.y)});}
    }
    polygon=next;
  }
  return convexHull(polygon);
}
function shape(points,pad=0){
  const b=bounds(points),axes=[];
  for(let i=0;i<points.length;i++){const a=points[i],z=points[(i+1)%points.length],length=Math.hypot(z.x-a.x,z.y-a.y);if(length>1e-12)axes.push({x:-(z.y-a.y)/length,y:(z.x-a.x)/length});}
  return {points,b,pad,axes};
}
function moved(s,x,y){return shape(s.points.map(p=>({x:p.x+x,y:p.y+y})),s.pad);}
function project(points,axis){let min=Infinity,max=-Infinity;for(const p of points){const d=p.x*axis.x+p.y*axis.y;min=Math.min(min,d);max=Math.max(max,d);}return {min,max};}
function separatedBounds(a,b,gap){return a.maxX+gap<=b.minX+EPS||b.maxX+gap<=a.minX+EPS||a.maxY+gap<=b.minY+EPS||b.maxY+gap<=a.minY+EPS;}
function conflict(a,b,gap,tick){
  const clearance=gap+a.pad+b.pad;
  if(separatedBounds(a.b,b.b,clearance))return false;
  tick((a.axes.length+b.axes.length)*(a.points.length+b.points.length));
  for(const axis of [...a.axes,...b.axes]){
    const p=project(a.points,axis),q=project(b.points,axis);
    if(p.max+clearance<=q.min+EPS||q.max+clearance<=p.min+EPS)return false;
  }
  return true;
}
function pointDistance(p,a,b){const dx=b.x-a.x,dy=b.y-a.y,n=dx*dx+dy*dy,t=n?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/n)):0;return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);}
function edgeDistance(a,b,c,d){return Math.min(pointDistance(a,c,d),pointDistance(b,c,d),pointDistance(c,a,b),pointDistance(d,a,b));}
function fitsStock(s,stock,margin,tick){
  const pad=margin+s.pad,b=s.b;
  if(b.minX<pad-EPS||b.minY<pad-EPS||b.maxX>stock.width-pad+EPS||b.maxY>stock.height-pad+EPS)return false;
  if(!stock.outline)return true;
  const poly=stock.outline;
  tick(s.points.length*poly.length*poly.length*4);
  for(let i=0;i<s.points.length;i++){
    const a=s.points[i],b=s.points[(i+1)%s.points.length];
    if(!containsSegment(a,b,poly))return false;
    if(pad>0)for(let j=0;j<poly.length;j++)if(edgeDistance(a,b,poly[j],poly[(j+1)%poly.length])<pad-EPS)return false;
  }
  return true;
}
// Maximum transform stretch bounds the importer's 0.01 mm curve tolerance.
// Full kerf width covers the planner's half-width offset with miter limit 2.
export function nestingAllowance(group,operation){
  let stretch=0;
  for(const item of group.items){const m=item.matrix||[1,0,0,1];stretch=Math.max(stretch,Math.hypot(...m));}
  return (operation?.kind==='cut'?Math.abs(operation.kerf||0):0)+(group.repairTolerance||0)+.01*stretch;
}
function entry(doc,group,index,padding,origin){
  const points=[];
  for(const item of group.items)for(const p of (item.draw||doc.paths[item.index]).points){const q=worldPoint(p,group,item);if(!Number.isFinite(q.x)||!Number.isFinite(q.y))throw new Error('Invalid artwork coordinates.');points.push({x:q.x-origin.x,y:q.y-origin.y});}
  if(!points.length)throw new Error('Part has no geometry.');
  const pad=padding(group);if(!Number.isFinite(pad)||pad<0||pad>1000)throw new Error('Invalid nesting allowance.');
  const hull=boundedHull(points),b=bounds(hull),w=b.maxX-b.minX,h=b.maxY-b.minY;
  return {index,group,shape:shape(hull,pad),w,h,area:w*h};
}
function orientation(e,angle){
  const points=e.shape.points.map(p=>angle?{x:-p.y,y:p.x}:{...p}),b=bounds(points);
  return {angle,shape:shape(points.map(p=>({x:p.x-b.minX,y:p.y-b.minY})),e.shape.pad)};
}
function coordinates(size,partSize,pad,stock,placed,axis,step,gap){
  const max=size-partSize-pad;if(max<pad-EPS)return [];
  const values=[pad,max],lo=axis==='x'?'minX':'minY',hi=axis==='x'?'maxX':'maxY';
  for(let x=pad;x<=max;x+=step)values.push(x);
  for(const p of stock.outline||[])values.push(p[axis]+pad,p[axis]-partSize-pad);
  for(const s of placed){const d=gap+s.pad+(pad-stock.margin);values.push(s.b[hi]+d,s.b[lo]-partSize-d);}
  return [...new Set(values.filter(v=>v>=pad-EPS&&v<=max+EPS).map(v=>Math.max(pad,Math.min(max,v))))].sort((a,b)=>a-b);
}
class SearchLimit extends Error{}
// A generator lets the worker report progress without giving it any editor or
// transport authority. Only a complete placement can become an editor change.
export function* nestOnStock(doc,groups,stock,{margin,gap,allowRotation=false,step=2,padding=()=>0,obstacles=[],maxWork=80_000_000,maxCandidates=300_000}={}){
  if(!Number.isFinite(stock.width)||stock.width<=0||stock.width>400||!Number.isFinite(stock.height)||stock.height<=0||stock.height>415||![stock.x??0,stock.y??0].every(Number.isFinite))throw new Error('Invalid stock bounds.');
  placement({minX:0,minY:0,maxX:0,maxY:0},stock,'corner',margin);
  if(!Number.isFinite(gap)||gap<0||gap>415||![.5,1,2,5].includes(step))throw new Error('Use a nonnegative gap and a supported search spacing.');
  if(!groups.length||groups.length+obstacles.length>200)throw new Error('Nest between 1 and 200 parts (including stationary parts).');
  if(stock.outline)validateOutline(stock.outline);
  let count=0;for(const g of [...groups,...obstacles])for(const i of g.items){count+=(i.draw||doc.paths[i.index]).points.length;if(count>250000)throw new Error('Nesting limit: 250,000 display points.');}
  const origin={x:stock.x??0,y:stock.y??0};
  const entries=groups.map((g,i)=>entry(doc,g,i,padding,origin));
  const fixed=obstacles.map((g,i)=>entry(doc,g,i,padding,origin).shape);
  const sorts=[(a,b)=>b.area-a.area,(a,b)=>b.h-a.h||b.w-a.w,(a,b)=>b.w-a.w||b.h-a.h,(a,b)=>a.index-b.index];
  let work=0,candidates=0,best=null,limited=false;
  const tick=n=>{work+=n;if(work>maxWork)throw new SearchLimit();};
  try{
    for(let pass=0;pass<sorts.length;pass++){
      const placed=[...fixed],positions=[],order=[...entries].sort((a,b)=>sorts[pass](a,b)||a.index-b.index);
      let height=0,width=0;
      for(const e of order){
        yield {pass:pass+1,passes:sorts.length,placed:positions.length,total:entries.length,candidates};
        let choice=null;
        for(const option of [orientation(e,0),...(allowRotation?[orientation(e,90)]:[])]){
          const s=option.shape,w=s.b.maxX,h=s.b.maxY,pad=margin+s.pad;
          const xs=coordinates(stock.width,w,pad,{...stock,margin},placed,'x',step,gap),ys=coordinates(stock.height,h,pad,{...stock,margin},placed,'y',step,gap);
          search:for(const y of ys)for(const x of xs){
            if(++candidates>maxCandidates)throw new SearchLimit();
            tick(1);
            if(candidates%1000===0)yield {pass:pass+1,passes:sorts.length,placed:positions.length,total:entries.length,candidates};
            const candidate=moved(s,x,y);
            if(placed.some(p=>conflict(candidate,p,gap,tick))||!fitsStock(candidate,stock,margin,tick))continue;
            const score=[Math.max(height,candidate.b.maxY+s.pad),Math.max(width,candidate.b.maxX+s.pad),y,x,option.angle];
            if(!choice||score.some((n,i)=>n<choice.score[i]-EPS&&score.slice(0,i).every((n,j)=>Math.abs(n-choice.score[j])<=EPS)))choice={index:e.index,x,y,angle:option.angle,shape:candidate,score};
            break search;
          }
        }
        if(!choice)break;
        positions.push(choice);placed.push(choice.shape);height=choice.score[0];width=choice.score[1];
      }
      if(positions.length===entries.length&&(!best||height<best.height-EPS||Math.abs(height-best.height)<=EPS&&width<best.width-EPS))best={positions,height,width};
    }
  }catch(error){if(!(error instanceof SearchLimit))throw error;limited=true;}
  if(!best)throw new Error(limited?'Nesting search limit reached without a complete fit. Nothing moved. Try fewer parts or a coarser search spacing.':'No complete fit found within the stock outline and stationary parts. Nothing moved. Try fewer parts, finer search spacing, a smaller gap, or 90° rotation.');
  const result=structuredClone(groups);
  for(const p of best.positions){const g=result[p.index];if(p.angle){const b=groupBounds(doc,[g]);rotateGroups([g],p.angle,{x:(b.minX+b.maxX)/2,y:(b.minY+b.maxY)/2});}const b=entry(doc,g,p.index,padding,{x:0,y:0}).shape.b;translate([g],p.x+origin.x-b.minX,p.y+origin.y-b.minY);}
  // Recheck the actual returned transforms, not just search envelopes. This also
  // accounts for numerical differences when rotating around a far-away origin.
  const actual=result.map((g,i)=>entry(doc,g,i,padding,origin).shape);
  const check=()=>{};
  for(let i=0;i<actual.length;i++)if(!fitsStock(actual[i],stock,margin,check)||[...fixed,...actual.slice(0,i)].some(p=>conflict(actual[i],p,gap,check)))throw new Error('Final placement verification failed. Nothing moved.');
  const minX=Math.min(...actual.map(s=>s.b.minX-s.pad)),minY=Math.min(...actual.map(s=>s.b.minY-s.pad));
  const maxX=Math.max(...actual.map(s=>s.b.maxX+s.pad)),maxY=Math.max(...actual.map(s=>s.b.maxY+s.pad));
  return {groups:result,report:{parts:groups.length,stationary:obstacles.length,x:minX,y:minY,width:maxX-minX,height:maxY-minY,candidates,work,limited,step}};
}

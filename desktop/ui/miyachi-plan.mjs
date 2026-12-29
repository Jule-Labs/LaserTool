// Plan in Y-up millimetres. Study coordinates are relative to the artwork centre.
import {worldPoint} from './project.mjs';
export function extent(lines) {
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity,count=0;
  for(const line of lines) for(const [x,y] of line){
    if(!Number.isFinite(x+y)||Math.abs(x)>1e7||Math.abs(y)>1e7)throw Error('Invalid coordinates');
    left=Math.min(left,x);right=Math.max(right,x);bottom=Math.min(bottom,y);top=Math.max(top,y);count++;
  }
  if(!count)throw Error('No vector paths on included layers');
  return {left,right,top,bottom,count,width:right-left,height:top-bottom};
}
function checkSchedule(layout){
 if(layout.layers.some(l=>l.include&&l.operation?.tabs))throw Error('Holding tabs require GRBL file export. DAT cannot represent tab gaps.')
 if(layout.repeat?.count>1||layout.layers.some(l=>l.include&&l.repeat?.count>1))throw Error('DAT cannot express workshop repeats and cooling. Use GRBL export or remove repeats.')
}
export function plan(doc,layout) {
  checkSchedule(layout)
  const objects=[];
  for(const layer of layout.layers){
    if(!layer.include)continue;
    const lines=[];
    for(const g of layout.groups) if(!g.construction&&g.layerId===layer.id)for(const item of g.items){
      const path=(item.draw||doc.paths[item.index]);
      const line=path.points.map(p=>{const {x,y}=worldPoint(p,g,item);return [x,y]});
      if(line.length<2)continue;
      if(path.closed && line[0].some((v,i)=>v!==line.at(-1)[i]))line.push([...line[0]]);
      lines.push(line);
    }
    if(lines.length)objects.push({name:layer.name,values:layer.miyachi||{},lines});
  }
  return centred(objects);
}
function centred(objects){
  const lines=objects.flatMap(o=>o.lines),bounds=extent(lines);
  for(const line of lines)for(const p of line){
    p[0]=Math.fround((p[0]-(bounds.left+bounds.right)/2)*1000)/1000;
    p[1]=Math.fround((p[1]-(bounds.top+bounds.bottom)/2)*1000)/1000;
  }
  return {objects,lines,bounds:extent(lines)};
}

// Sample a path by travelled distance. Blank jumps are separate segments.
export function trajectory(lines,frame=false){
  const {left:l,right:r,top:t,bottom:b}=extent(lines);
  if(frame)lines=[[[l,b],[r,b],[r,t],[l,t],[l,b]]];
  let prev,total=0;
  const segments=[];
  for(const line of lines)for(const [i,p] of line.entries()){
    if(prev){
      const length=Math.hypot(p[0]-prev[0],p[1]-prev[1]);
      if(length)segments.push({a:prev,b:p,skip:i===0,length,end:total+=length});
    }
    prev=p;
  }
  if(!total)throw Error('No movement in artwork');
  function sample(f){
    const d=Math.min(1,Math.max(0,f))*total;
    let lo=0,hi=segments.length-1;
    while(lo<hi){const mid=(lo+hi)>>1;if(segments[mid].end<d)lo=mid+1;else hi=mid}
    const {a,b,skip,length,end}=segments[lo],k=1-(end-d)/length;
    return {x:a[0]+(b[0]-a[0])*k,y:a[1]+(b[1]-a[1])*k,skip};
  }
  return {sample,total,lines};
}

export function fromWorkshop(result,layout) {
  checkSchedule(layout)
  if(!result.rehearsalAllowed)throw Error('Resolve the workshop Preview errors first, including unassigned operations.');
  const objects=[];
  let count=0,paths=0;
  for(const p of result.paths){
    if(!p.powered||p.kind==='travel')continue;
    const layer=layout.layers.find(l=>l.id===p.layerId);
    if(!layer?.include)throw Error('Unexpected planned layer');
    if(objects.at(-1)?.id!==layer.id)objects.push({name:layer.name,id:layer.id,values:layer.miyachi||{},lines:[],fillMask:[]});
    count+=p.points.length;
    if(count>250000||++paths>10000||objects.length>64)throw Error('Plan exceeds DAT limits. Reduce paths, passes or layers.');
    objects.at(-1).fillMask.push(p.kind==='fill');
    objects.at(-1).lines.push(p.points.map(q=>[q.x,q.y]));
  }
  return centred(objects);
}

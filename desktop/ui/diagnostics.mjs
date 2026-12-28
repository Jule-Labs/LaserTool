// Diagnostic references are valid only for their immutable plan snapshot.
const indexes=new WeakMap();
function targetPaths(result,target){
  if(!indexes.has(result)){
    const layers=new Map(),groups=new Map();
    for(const p of result.paths){if(p.kind==='travel'||p.pass>1)continue;
      for(const [map,id] of [[layers,p.layerId],[groups,p.groupId]]){if(!id)continue;if(!map.has(id))map.set(id,[]);map.get(id).push(p);}}
    indexes.set(result,{layers,groups});
  }
  const index=indexes.get(result),paths=(target.groupId?index.groups.get(target.groupId):index.layers.get(target.layerId))||[];
  return paths.filter(p=>(!target.layerId||p.layerId===target.layerId)&&(!target.sourceIndices?.length||(p.sourceIndices||[p.sourceIndex]).some(i=>target.sourceIndices.includes(i))));
}
export function hasDiagnosticLocation(result,diagnostic){const t=diagnostic.target||{};return Boolean(t.points?.length||targetPaths(result,t).length);}
export function diagnosticView(result, diagnostic) {
  const target = diagnostic.target || {};
  const paths = targetPaths(result,target).map(p=>p.points);
  const points = target.points || [];
  const focus = points.length ? [points] : paths;
  const bounds = {minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity};
  for (const line of focus) for (const p of line) {
    bounds.minX=Math.min(bounds.minX,p.x);bounds.minY=Math.min(bounds.minY,p.y);
    bounds.maxX=Math.max(bounds.maxX,p.x);bounds.maxY=Math.max(bounds.maxY,p.y);
  }
  if (!Number.isFinite(bounds.minX)) return {paths,points,bounds:null};
  // Keep sub-micron gaps inspectable without suggesting a millimetre-sized gap.
  const pad=Math.max(5,Math.max(bounds.maxX-bounds.minX,bounds.maxY-bounds.minY)*.1);
  bounds.minX-=pad;bounds.maxX+=pad;bounds.minY-=pad;bounds.maxY+=pad;
  return {paths,points,bounds};
}
export function drawDiagnostic(ctx, screen, {paths,points}) {
  ctx.save();ctx.globalAlpha=1;ctx.strokeStyle='#ffcf70';ctx.lineWidth=3;ctx.setLineDash([]);
  for (const line of paths) {ctx.beginPath();line.forEach((p,i)=>{const q=screen(p);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});ctx.stroke();}
  if(points.length){ctx.strokeStyle='#ff7e96';ctx.setLineDash([4,3]);ctx.beginPath();points.forEach((p,i)=>{const q=screen(p);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});ctx.stroke();ctx.setLineDash([]);
    for(const p of points){const q=screen(p);ctx.beginPath();ctx.arc(q.x,q.y,7,0,Math.PI*2);ctx.stroke();}}
  ctx.restore();
}

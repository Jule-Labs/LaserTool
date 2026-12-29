// Stock is independent of artwork. Polygon vertices are local to its bounding box.
const EPS = 1e-8;
const cross = (a,b,c) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const distance = (a,b) => Math.hypot(b.x-a.x,b.y-a.y);
const on = (p,a,b) => Math.abs(cross(a,b,p))<=EPS && p.x>=Math.min(a.x,b.x)-EPS && p.x<=Math.max(a.x,b.x)+EPS && p.y>=Math.min(a.y,b.y)-EPS && p.y<=Math.max(a.y,b.y)+EPS;
export function intersects(a,b,c,d) {
  const x=cross(a,b,c),y=cross(a,b,d),z=cross(c,d,a),w=cross(c,d,b);
  return ((x>0&&y<0||x<0&&y>0)&&(z>0&&w<0||z<0&&w>0))||on(c,a,b)||on(d,a,b)||on(a,c,d)||on(b,c,d);
}
export function validateOutline(points) {
  if(!Array.isArray(points)||points.length<3||points.length>64||points.some(p=>!p||![p.x,p.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e7)))throw new Error('Use 3–64 finite outline vertices, one X, Y pair per line.');
  let area=0;
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length],c=points[(i+2)%points.length];
    if(distance(a,b)<1e-7)throw new Error('Outline has repeated or coincident vertices. Do not repeat the first point.');
    if(on(c,a,b)||on(a,b,c))throw new Error('Outline edges fold back over one another.');
    area+=a.x*b.y-b.x*a.y;
    for(let j=i+2;j<points.length;j++)if(!(i===0&&j===points.length-1)&&intersects(a,b,points[j],points[(j+1)%points.length]))throw new Error('Outline must not cross or touch itself.');
  }
  if(Math.abs(area)<1e-7)throw new Error('Outline must enclose an area.');
  return points.map(({x,y})=>({x,y}));
}
export function stockFromPoints(points,enabled=true) {
  const outline=validateOutline(points),x=Math.min(...outline.map(p=>p.x)),y=Math.min(...outline.map(p=>p.y));
  return validateStock({enabled,x,y,width:Math.max(...outline.map(p=>p.x))-x,height:Math.max(...outline.map(p=>p.y))-y,outline:outline.map(p=>({x:p.x-x,y:p.y-y}))});
}
export function validateStock(stock) {
  const {enabled,x,y,width,height}=stock;
  if(typeof enabled!=='boolean'||![x,y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e7)||!Number.isFinite(width)||width<=0||width>400||!Number.isFinite(height)||height<=0||height>415)throw new Error('Stock envelope must be at most 400 × 415 mm.');
  const result={enabled,x,y,width,height};
  if(stock.outline!==undefined){
    const outline=validateOutline(stock.outline);
    const xs=outline.map(p=>p.x),ys=outline.map(p=>p.y);
    if(Math.abs(Math.min(...xs))>EPS||Math.abs(Math.min(...ys))>EPS||Math.abs(Math.max(...xs)-width)>EPS||Math.abs(Math.max(...ys)-height)>EPS)throw new Error('Outline does not match its stock envelope.');
    result.outline=outline;
  }
  return result;
}
export function stockPoints(s) {
  return (s.outline||[{x:0,y:0},{x:s.width,y:0},{x:s.width,y:s.height},{x:0,y:s.height}]).map(p=>({x:p.x+s.x,y:p.y+s.y}));
}
export function parseStockPoints(text) {
  return text.trim().split(/\n/).map(line=>{
    const pair=line.trim().split(/[\s,;]+/);
    if(pair.length!==2||pair.some(s=>!s||!Number.isFinite(Number(s))))throw new Error('Enter one X, Y pair per line in millimetres.');
    return {x:Number(pair[0]),y:Number(pair[1])};
  });
}
export function containsPoint(p,polygon) {
  let inside=false;
  for(let i=0;i<polygon.length;i++){
    const a=polygon[i],b=polygon[(i+1)%polygon.length];
    if(on(p,a,b))return true;
    if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
  }
  return inside;
}
// Split at every boundary intersection; endpoints alone miss concave cutouts.
export function containsSegment(a,b,polygon) {
  if(!containsPoint(a,polygon)||!containsPoint(b,polygon))return false;
  const dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy,cuts=[0,1];
  if(length<1e-20)return true;
  for(let i=0;i<polygon.length;i++){
    const c=polygon[i],d=polygon[(i+1)%polygon.length],ex=d.x-c.x,ey=d.y-c.y,den=dx*ey-dy*ex;
    if(Math.abs(den)>1e-12){const t=((c.x-a.x)*ey-(c.y-a.y)*ex)/den,u=((c.x-a.x)*dy-(c.y-a.y)*dx)/den;if(t>0&&t<1&&u>=-EPS&&u<=1+EPS)cuts.push(t);}
    else for(const p of [c,d])if(on(p,a,b))cuts.push(((p.x-a.x)*dx+(p.y-a.y)*dy)/length);
  }
  cuts.sort((a,b)=>a-b);
  for(let i=1;i<cuts.length;i++){const t=(cuts[i-1]+cuts[i])/2;if(!containsPoint({x:a.x+t*dx,y:a.y+t*dy},polygon))return false;}
  return true;
}
export function containsRectangle(polygon,x,y,w,h) {
  const r=[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
  return r.every((p,i)=>containsSegment(p,r[(i+1)%4],polygon));
}

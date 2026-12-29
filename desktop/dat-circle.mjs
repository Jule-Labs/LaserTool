// Centred algebraic fit to a single closed traversal. Measurements refer to
// stored vertices, before any object, lens or controller transforms.
export function circleEvidence(points) {
  const n=points.length-1;
  if(n<12 || points[0][0]!==points[n][0] || points[0][1]!==points[n][1])return;
  let x=0,y=0;
  for(let i=0;i<n;i++){x+=points[i][0]/n;y+=points[i][1]/n;}
  let xx=0,yy=0,xy=0,xr=0,yr=0;
  for(let i=0;i<n;i++){
    const u=points[i][0]-x,v=points[i][1]-y,q=u*u+v*v;
    xx+=u*u;yy+=v*v;xy+=u*v;xr+=u*q;yr+=v*q;
  }
  const det=xx*yy-xy*xy;
  if(!(det>1e-10*(xx+yy)**2))return;
  x+=(xr*yy-yr*xy)/(2*det);
  y+=(yr*xx-xr*xy)/(2*det);
  let radius=0,lo=Infinity,hi=0,sweep=0,turn=0,minChordRadius=Infinity;
  for(let i=0;i<n;i++){
    const a=points[i][0]-x,b=points[i][1]-y,c=points[i+1][0]-x,d=points[i+1][1]-y;
    const r=Math.hypot(a,b),angle=Math.atan2(a*d-b*c,a*c+b*d);
    if(!angle || Math.abs(angle)>Math.PI/3 || angle*turn<0)return;
    const dx=c-a,dy=d-b,t=Math.max(0,Math.min(1,-(a*dx+b*dy)/(dx*dx+dy*dy)));
    minChordRadius=Math.min(minChordRadius,Math.hypot(a+t*dx,b+t*dy));
    turn=angle;sweep+=angle;radius+=r/n;lo=Math.min(lo,r);hi=Math.max(hi,r);
  }
  const vertexError=Math.max(hi-radius,radius-lo);
  if(!Number.isFinite(radius+vertexError+minChordRadius)||Math.abs(Math.abs(sweep)-2*Math.PI)>1e-5||
      radius<=0||vertexError>radius*.01)return;
  return {kind:'single-turn fit',center:[x,y],diameter:2*radius,segments:n,
    direction:sweep>0?'CCW':'CW',vertexError,pathError:Math.max(vertexError,radius-minChordRadius)};
}

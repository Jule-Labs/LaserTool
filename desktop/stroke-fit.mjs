// Input is already sampled, centred XY in mm. Never join separate strokes.
export function tolerance(value = 0) {
  if (!Number.isFinite(value) || value < 0 || value > 0.1)
    throw Error('Choose a stroke tolerance from 0 to 0.1 mm.');
  return value;
}

export function fitStroke(points, limit) {
  if (!tolerance(limit) || points.length < 3) return points;
  const same = (a,b) => a[0] === b[0] && a[1] === b[1];
  const p = points.filter((v,i) => !i || !same(v,points[i-1]));
  const last = p.length-1;
  if (last < 1) return points; // preserve intentional stationary paths
  const keep = new Uint8Array(p.length);
  keep[0] = keep[last] = 1;
  for (const axis of [0,1]) {
    let lo = 0, hi = 0;
    for (let i=1;i<=last;i++) {
      if (p[i][axis] < p[lo][axis]) lo = i;
      if (p[i][axis] > p[hi][axis]) hi = i;
    }
    keep[lo] = keep[hi] = 1;
  }
  // Pin turns of 30 degrees or more, even on features smaller than the tolerance.
  for (let i=1;i<last;i++) {
    const [x,y] = p[i], a=x-p[i-1][0], b=y-p[i-1][1], c=p[i+1][0]-x, d=p[i+1][1]-y;
    if (a*c+b*d <= Math.sqrt(0.75*(a*a+b*b)*(c*c+d*d))) keep[i]=1;
  }
  const spans = [];
  for (let i=1,start=0;i<=last;i++) if (keep[i]) {
    if (i-start>1) spans.push([start,i]);
    start=i;
  }
  // Bound adversarial splits by retaining the original samples on exhaustion.
  let budget = 32*p.length;
  while (spans.length) {
    const [i,j] = spans.pop();
    const [x,y]=p[i], dx=p[j][0]-x, dy=p[j][1]-y, norm=dx*dx+dy*dy;
    if (!norm || (budget -= j-i) < 0) return points;
    let worst=limit*limit, split=0, prev=0;
    for (let k=i+1;k<j;k++) {
      const u=p[k][0]-x, v=p[k][1]-y, t=(u*dx+v*dy)/norm;
      if (t<prev || t>1) { split=k; break; }
      prev=t;
      const error=(u-t*dx)**2+(v-t*dy)**2;
      if (error>worst) { worst=error; split=k; }
    }
    if (split) {
      keep[split]=1;
      if (split-i>1) spans.push([i,split]);
      if (j-split>1) spans.push([split,j]);
    }
  }
  const result=p.filter((_,i)=>keep[i]);
  return same(p[0],p[last]) && result.length<4 ? points : result;
}

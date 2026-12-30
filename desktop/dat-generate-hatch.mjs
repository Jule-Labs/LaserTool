// Reconstruct straight hatch strokes in scanner coordinates from closed rings.
// Use the even-odd rule across rings. Never connect strokes across a gap.
export function generateHatch(lines, values, scale) {
  const field = key => values['Object.' + key];
  const style = field('MarkFillStyle'), spacing = field('MarkFillSpacing');
  const trim = field('FillLineGrowth') ?? 0, gap = field('FillGapTolerance') ?? 0;
  const angles = [field('MarkFillSlope1') ?? 0];
  if (style === 1) angles.push(field('MarkFillSlope2') ?? 90);
  if (![0,1,2].includes(style) || !Number.isInteger(spacing) || spacing < 1)
    throw Error('Choose a fill style and positive spacing in bits on every included layer.');
  if (!angles.every(a => Number.isInteger(a) && Math.abs(a) <= 90))
    throw Error('Hatch slopes must be whole degrees from −90 to 90.');
  if (!(scale > 0 && Number.isFinite(scale)) || !(trim >= 0 && gap >= 0) ||
      field('SpacingGrowth') || field('MarkFillPath') || ![0,1].includes(field('MarkFillNumPasses') ?? 1))
    throw Error('Use fixed spacing, a basic fill path, one fill pass and nonnegative shortening and gap tolerance.');
  if (!lines.length || lines.some(l=>l.length<4 || l[0][0]!==l.at(-1)[0] || l[0][1]!==l.at(-1)[1]))
    throw Error('Hatching needs closed outlines only. Exclude open paths and previously imported fill strokes.');
  let budget=5000000;
  const out=[];
  for(const angle of angles){
    const c=Math.cos(angle*Math.PI/180), s=Math.sin(angle*Math.PI/180);
    const xy=(u,v)=>[(c*u-s*v)/scale,(s*u+c*v)/scale];
    const edges=[];
    let low=Infinity,high=-Infinity;
    for(const ring of lines){
      let prev;
      for(const [x,y] of ring){
        const u=(c*x+s*y)*scale, v=(-s*x+c*y)*scale;
        low=Math.min(low,v);high=Math.max(high,v);
        if(prev && v!==prev.v){
          const slope=(u-prev.u)/(v-prev.v);
          edges.push({u,v,slope,lo:Math.min(v,prev.v),hi:Math.max(v,prev.v),inset:trim*Math.hypot(1,slope)});
        }
        prev={u,v};
      }
    }
    const start=Math.round(high)-1, rows=Math.ceil((start-low)/spacing);
    if(!Number.isFinite(rows) || rows>10000 || (budget-=Math.max(0,rows)*edges.length)<0)
      throw Error('Too many hatch intersections. Increase spacing or simplify the outlines.');
    const before=out.length;
    for(let i=0;i<rows;i++){
      const v=start-i*spacing;
      const hits=[];
      for(const e of edges)if(v>=e.lo && v<e.hi)
        hits.push({u:e.u+(v-e.v)*e.slope,inset:e.inset});
      hits.sort((a,b)=>a.u-b.u);
      if(hits.length%2)throw Error('Unpaired hatch intersection. Check outline closure.');
      const row=[];
      for(let j=0;j<hits.length;j+=2){
        if(j && gap && hits[j].u-hits[j-1].u<=gap)
          throw Error('Gap tolerance may bridge separate strokes. Set it to zero.');
        const a=hits[j].u+hits[j].inset,b=hits[j+1].u-hits[j+1].inset;
        if(b>a)row.push([xy(a,v),xy(b,v)]);
      }
      if(style===2 && i%2)row.reverse().forEach(l=>l.reverse());
      if(out.length+row.length>10000)throw Error('Too many hatch strokes.');
      out.push(...row);
    }
    if(out.length===before)throw Error('No hatch strokes fit. Check spacing and shortening.');
  }
  return out;
}

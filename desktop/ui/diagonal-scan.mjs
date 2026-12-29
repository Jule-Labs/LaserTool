// Sweep x + y = k (or x + height - y = k) through a piecewise-constant
// depth mask. Every cell boundary is a possible start or end of a run.
export function diagonalScan(depth,{width,height,cols,rows},level,rising,interlace,remaining){
  const dx=width/cols,dy=height/rows;
  const lines=Math.ceil((width+height)/(Math.SQRT2*Math.min(dx,dy)));
  if(lines>20000)throw Error('Diagonal scan too dense. Increase the relief spacing.');
  const result=[];
  const point=(x,k)=>({x:Math.min(width,Math.max(0,x)),y:Math.min(height,Math.max(0,rising?height-k+x:k-x))});
  let work=0;
  const step=interlace?2:1;
  for(let bank=0;bank<step;bank++)for(let i=bank;i<lines;i+=step){
    const k=(i+.5)*(width+height)/lines;
    let x=Math.max(0,k-height),stop=Math.min(width,k),start=null;
    const runs=[];
    const finish=end=>{
      if(start===null)return;
      if(result.length+runs.length>=remaining)throw Error('More than 10,000 scan lines. Reduce slices or use a coarser spacing.');
      runs.push([point(start,k),point(end,k)]);
      start=null;
    };
    let col=Math.floor(x/dx),row=Math.ceil((k-x)/dy)-1;
    while(x<stop-1e-10){
      if(++work>5000000)throw Error('Diagonal scan too complex. Reduce the relief size.');
      const right=(col+1)*dx,top=k-row*dy;
      const end=Math.min(stop,right,top);
      if(end>x+1e-10){
        const index=(rising?row:rows-row-1)*cols+col;
        if(depth[index]>=level)start??=x;
        else finish(x);
      }
      if(right<=end+1e-10)col++;
      if(top<=end+1e-10)row--;
      x=Math.max(x,end);
    }
    finish(stop);
    if(Math.floor(i/step)%2){runs.reverse();for(const run of runs)run.reverse();}
    result.push(...runs);
  }
  return result;
}

// A deliberately narrow interpreter for LaserTool's raster dialect. Rebuild
// each sampled row from the final rounded coordinates, independently of RLE.
export function auditRaster({pixels,cols,rows,height,config:c},code){
 const lines=code.trimEnd().split('\n')
 let cursor=0
 const fail=reason=>{throw Error('Raster verification failed near line '+cursor+' · '+reason)}
 const read=()=>lines[cursor++]??''
 function expect(word){if(read()!==word)fail('expected '+word)}
 function coordinate(value,target){
  if(!Number.isFinite(value)||Math.abs(value-target)>.00000051)fail('position mismatch')
 }
 while(lines[cursor]?.startsWith('(')&&lines[cursor].endsWith(')'))cursor++
 for(const word of ['M5 S0','M9','G21 G90 G94 G17','G54','G92.1','G49'])expect(word)
 if(c.air)expect('M8')
 const step=c.width/cols,peak=Math.round(c.power*10)
 let scans=0,marked=0,peakBytes=0
 const power=i=>Math.round(pixels[i]*peak/255)
 for(let row=0;row<rows;row++){
  let blank=true
  for(let col=0;col<cols;col++)if(power(row*cols+col)>0){blank=false;break}
  if(blank)continue
  scans++
  const reverse=c.bidirectional&&row%2===1,dir=reverse?-1:1
  const x0=c.x+(reverse?c.offset:0),start=reverse?cols:0,end=reverse?0:cols
  expect('M5 S0')
  const rapid=/^G0 X(-?[0-9.]+) Y(-?[0-9.]+)$/.exec(read())
  if(!rapid)fail('missing rapid')
  coordinate(+rapid[1],x0+start*step-dir*c.overscan)
  coordinate(+rapid[2],c.y+height*(rows-row-.5)/rows)
  expect('M4 S0')
  const feed=/^F([0-9.]+)$/.exec(read())
  if(!feed)fail('missing feed')
  coordinate(+feed[1],c.speed)
  let x=+rapid[1]
  function move(){
   const line=read(),m=/^G1 X(-?[0-9.]+) S(\d+)$/.exec(line)
   if(!m||!Number.isFinite(+m[1])||(+m[1]-x)*dir<=0)fail('invalid feed motion')
   x=+m[1]
   return {s:+m[2],bytes:line.length+1}
  }
  function blankMove(target){
   if(move().s!==0)fail('powered overscan')
   coordinate(x,target)
  }
  if(c.overscan)blankMove(x0+start*step)
  let edge=start,bytes=0
  while(edge!==end){
   const m=move()
   bytes+=m.bytes
   const dest=Math.round((x-x0)/step)
   if(dest<0||dest>cols||(dest-edge)*dir<=0)fail('invalid cell boundary')
   coordinate(x,x0+dest*step)
   for(let j=Math.min(edge,dest);j<Math.max(edge,dest);j++){
    if(m.s!==power(row*cols+j))fail('power mismatch on row '+(row+1))
    if(m.s)marked++
   }
   edge=dest
  }
  peakBytes=Math.max(peakBytes,bytes)
  if(c.overscan)blankMove(x0+end*step+dir*c.overscan)
 }
 for(const word of ['M5 S0','M9','M2'])expect(word)
 if(cursor!==lines.length||!marked)fail('unexpected end of program')
 return {scans,marked,maxRowBytesPerSecond:Math.ceil(peakBytes*c.speed/(60*c.width))}
}

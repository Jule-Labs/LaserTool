// O(active rows) timeline, independent of the number of pixel runs.
// Transfers are illustrative, using the same fallback as vector travel.
export function scanTimeline(image,rows,next,feed=3000){
 const {config:c,height}=image,dy=height/image.rows
 let total=0,last=null
 const moves=[]
 function add(a,b,seconds,row,reverse){
  if(seconds>0)moves.push({a,b,start:total,end:total+seconds,row,reverse})
  total+=seconds
 }
 function link(b,row){
  if(last&&b)add(last,b,60*Math.hypot(last.x-b.x,last.y-b.y)/feed,row)
 }
 for(const row of rows){
  const reverse=c.bidirectional&&row%2===1
  const y=c.y+height-(row+.5)*dy,x=c.x+(reverse?c.offset:0)
  const l={x:x-c.overscan,y},r={x:x+c.width+c.overscan,y}
  const a=reverse?r:l,b=reverse?l:r
  link(a,row)
  add(a,b,60*(c.width+2*c.overscan)/c.speed,row,reverse)
  last=b
 }
 link(next,image.rows)
 return {moves,total}
}
export function scanAt(track,time,image,pixels){
 if(time>=track.total)return null
 let lo=0,hi=track.moves.length
 while(lo<hi){
  const mid=(lo+hi)>>1
  if(track.moves[mid].end<=time)lo=mid+1
  else hi=mid
 }
 const {a,b,start,end,row,reverse}=track.moves[lo]
 const t=(time-start)/(end-start),x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t
 const {config:c,cols}=image
 const along=t*(c.width+2*c.overscan)-c.overscan
 const k=Math.floor(along*cols/c.width)
 const travel=reverse===undefined
 const overscan=!travel&&(k<0||k>=cols)
 const power=travel||overscan?0:Math.round(Math.round(c.power*10)*pixels[row*cols+(reverse?cols-1-k:k)]/255)
 return {a,x,y,row,reverse,travel,overscan,power}
}

export function scanPlayback(image,rows,next,feed){
 const track=scanTimeline(image,rows,next,feed)
 const {cols,height,config:c}=image,pixels=Uint8Array.fromBase64(image.cells)
 const peak=Math.round(c.power*10)
 // Separate odd and even rows so signed offsets survive zoom and backwards scrubbing.
 const planes=[false,true].filter(r=>!r||c.bidirectional).map(reverse=>{
  const grid=document.createElement('canvas')
  grid.width=cols;grid.height=image.rows
  const g=grid.getContext('2d'),data=g.createImageData(cols,image.rows)
  for(const row of rows){
   if(Boolean(c.bidirectional&&row%2)!==reverse)continue
   for(let i=row*cols;i<(row+1)*cols;i++){
    const power=Math.round(peak*pixels[i]/255)
    if(!power)continue
    data.data.set([179,236,215,Math.round(255*power/peak)],4*i)
   }
  }
  g.putImageData(data,0,0)
  return {grid,reverse}
 })
 function paint(ctx,screen,time,travel){
  const current=scanAt(track,time,image,pixels)
  ctx.save()
  ctx.imageSmoothingEnabled=false
  for(const {grid,reverse} of planes){
   const x=c.x+(reverse?c.offset:0)
   const a=screen({x,y:c.y+height}),b=screen({x:x+c.width,y:c.y})
   const w=b.x-a.x,h=b.y-a.y
   ctx.save()
   if(current){
    const y=a.y+current.row*h/image.rows
    ctx.beginPath()
    ctx.rect(a.x,a.y,w,y-a.y)
    if(current.reverse===reverse){
     const u=Math.max(0,Math.min(w,screen(current).x-a.x))
     ctx.rect(a.x+(reverse?u:0),y,reverse?w-u:u,h/image.rows)
    }
    ctx.clip()
   }
   ctx.drawImage(grid,a.x,a.y,w,h)
   ctx.restore()
  }
  if(current&&travel){
   const a=screen(current.a),b=screen(current)
   ctx.setLineDash([3,4]);ctx.strokeStyle='#c9dcf1'
   ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke()
  }
  ctx.restore()
  return current
 }
 const starts=track.moves.filter(m=>m.reverse!==undefined).map(m=>m.start)
 return {total:track.total,paint,starts}
}

import {auditRaster} from './raster-audit.mjs'
// Raster work is a separate, absolute, file-only GRBL plan.
// Image coordinates run from the top left. Machine XY starts at bottom left.
export const defaults={width:40,pitch:.15,x:10,y:10,overscan:2,speed:1200,power:0,
 left:0,right:0,top:0,bottom:0,rotation:0,brightness:0,contrast:0,gamma:1,threshold:128,
 method:'gray',invert:false,bidirectional:true,air:false,offset:0}
const ranges={width:[.1,400],pitch:[.025,5],x:[0,400],y:[0,415],overscan:[0,50],speed:[1,100000],power:[0,100],
 left:[0,99],right:[0,99],top:[0,99],bottom:[0,99],brightness:[-100,100],contrast:[-100,100],
 gamma:[.1,5],threshold:[1,254],offset:[-3,3]}
export function settings(input){
 const c={}
 for(const [key,[min,max]] of Object.entries(ranges)){
  const value=input?.[key]
  if(!Number.isFinite(value)||value<min||value>max)throw Error(key+' must be '+min+' to '+max+'.')
  c[key]=value
 }
 for(const key of ['invert','bidirectional','air']){
  if(typeof input[key]!=='boolean')throw Error('Invalid switch.')
  c[key]=input[key]
 }
 if(!['gray','threshold','floyd','atkinson'].includes(input.method)||![0,90,180,270].includes(input.rotation))throw Error('Unknown raster mode.')
 if(c.left+c.right>=100||c.top+c.bottom>=100)throw Error('Crop removes the whole image.')
 return {...c,method:input.method,rotation:input.rotation}
}
export function geometry(w,h,c){
 if(![w,h].every(v=>Number.isSafeInteger(v)&&v>0&&v<=25000000)||w*h>25000000)throw Error('Use an image up to 25 megapixels.')
 const sx=w*c.left/100,sy=h*c.top/100,sw=w*(100-c.left-c.right)/100,sh=h*(100-c.top-c.bottom)/100
 const rotated=c.rotation%180!==0
 const height=c.width*(rotated?sw/sh:sh/sw)
 const cols=Math.ceil(c.width/c.pitch),rows=Math.ceil(height/c.pitch)
 if(height>415||height<.01||cols*rows>4000000||Math.max(cols,rows)>16000)throw Error('Reduce image size or increase line interval. Maximum 4 million cells and 16,000 per axis.')
 return {sx,sy,sw,sh,height,cols,rows}
}
export function tones(rgba,cols,rows,c){
 if(rgba.length!==4*cols*rows)throw Error('Unexpected image dimensions.')
 const pixels=new Uint8Array(cols*rows),errors=new Float32Array(pixels.length)
 const diffuse=c.method==='floyd'||c.method==='atkinson'
 const spread=(x,y,e)=>{if(x>=0&&x<cols&&y<rows&&rgba[(y*cols+x)*4+3])errors[y*cols+x]+=e}
 for(let y=0;y<rows;y++){
  const d=y%2?-1:1
  for(let k=0;k<cols;k++){
   const x=d===1?k:cols-1-k,i=y*cols+x,j=4*i
   const alpha=rgba[j+3]/255
   if(!alpha)continue
   const gray=(.2126*rgba[j]+.7152*rgba[j+1]+.0722*rgba[j+2])/255
   const light=Math.max(0,Math.min(1,(gray-.5)*(1+c.contrast/100)+.5+c.brightness/100))**(1/c.gamma)
   const ink=255*alpha*(c.invert?light:1-light)+errors[i]
   if(!diffuse){pixels[i]=c.method==='gray'?Math.round(ink):ink>=c.threshold?255:0;continue}
   pixels[i]=ink>=127.5?255:0
   const e=ink-pixels[i]
   if(c.method==='floyd'){
    spread(x+d,y,e*7/16);spread(x-d,y+1,e*3/16);spread(x,y+1,e*5/16);spread(x+d,y+1,e/16)
   }else{
    for(const [a,b] of [[d,0],[2*d,0],[-d,1],[0,1],[d,1],[0,2]])spread(x+a,y+b,e/8)
   }
  }
 }
 return pixels
}
export function planRaster(input,field,emit=false){
 const {pixels,cols,rows,height}=input,c=settings(input.config)
 if(!(pixels instanceof Uint8Array)||![cols,rows].every(v=>Number.isInteger(v)&&v>0&&v<=16000)||
  cols*rows!==pixels.length||pixels.length>4000000||!Number.isFinite(height)||height<.01||height>415||
  cols!==Math.ceil(c.width/c.pitch)||rows!==Math.ceil(height/c.pitch))throw Error('Invalid raster grid.')
 if(!Number.isFinite(field?.width)||!Number.isFinite(field?.height))throw Error('Choose a machine.')
 if(c.overscan>0&&c.overscan<.001)throw Error('Use zero or at least 0.001 mm overscan.')
 const peak=Math.round(c.power*10)
 if(!peak)throw Error('Set maximum power to at least 0.1%.')
 const dx=c.width/cols,dy=height/rows
 const shift=c.bidirectional&&rows>1?c.offset:0
 const left=c.x-c.overscan+Math.min(0,shift),right=c.x+c.width+c.overscan+Math.max(0,shift)
 if(left< -1e-8||right>field.width+1e-8||c.y+height>field.height+1e-8)throw Error('Image, reverse offset or overscan exceeds bed. X '+left.toFixed(3)+'…'+right.toFixed(3)+', Y '+c.y.toFixed(3)+'…'+(c.y+height).toFixed(3)+' mm.')
 const code=['(LaserTool raster - experimental file only)','(GRBL 1.1 M4 laser mode $32=1 $30=1000 $31=0)','(Absolute G54 mm - clears G92 and tool offset - verify starting travel)','M5 S0','M9','G21 G90 G94 G17','G54','G92.1','G49']
 if(c.air)code.push('M8')
 const fmt=x=>String(+x.toFixed(6))
 const scanRows=[]
 let scans=0,blocks=0,marked=0
 for(let row=0;row<rows;row++){
  const reverse=c.bidirectional&&row%2===1,sign=reverse?-1:1
  const origin=c.x+(reverse?c.width+shift:0),y=c.y+height-(row+.5)*dy
  const value=k=>Math.round(peak*pixels[row*cols+(reverse?cols-1-k:k)]/255)
  let first=0
  while(first<cols&&!value(first))first++
  if(first===cols)continue
  scanRows.push(row)
  scans++
  if(emit){
   code.push('M5 S0','G0 X'+fmt(origin-sign*c.overscan)+' Y'+fmt(y),'M4 S0','F'+fmt(c.speed))
   if(c.overscan)code.push('G1 X'+fmt(origin)+' S0')
  }
  for(let k=0;k<cols;){
   const start=k,power=value(k++)
   while(k<cols&&value(k)===power)k++
   if(++blocks>450000)throw Error('Over 450,000 runs. Increase interval, shrink the image or use a binary mode.')
   if(power)marked+=k-start
   if(emit)code.push('G1 X'+fmt(origin+sign*k*dx)+' S'+power)
  }
  if(emit&&c.overscan)code.push('G1 X'+fmt(origin+sign*(c.width+c.overscan))+' S0')
 }
 if(!scans)throw Error('No powered pixels at these settings.')
 code.push('M5 S0','M9','M2','')
 const output=emit?code.join('\n'):null
 const audit=emit?auditRaster(input,output):null
 return {scanRows,scans,blocks,marked,left,right,seconds:60*scans*(c.width+2*c.overscan)/c.speed,code:output,audit}
}

// For each speed, draw a forward-only group and a second alternating group.
// A zero correction is intentional, including when a job has a saved shift.
export function scanTest(input,field,emit=false){
 const base=settings(input.config)
 const speeds=input.speeds
 if(!Array.isArray(speeds)||speeds.length<1||speeds.length>6||new Set(speeds).size!==speeds.length||
  !speeds.every(v=>Number.isInteger(v)&&v>=1&&v<=100000))throw Error('Use 1–6 distinct whole speeds in mm/min.')
 const cols=200,rows=8,pitch=.2,width=cols*pitch,height=rows*pitch
 const pixels=new Uint8Array(cols*rows)
 for(let row=0;row<rows;row++){
  for(const start of [20,85,150])pixels.fill(255,row*cols+start,row*cols+start+30)
 }
 const parts=[]
 for(const [i,speed] of speeds.entries()){
  for(const bidirectional of [false,true]){
   const y=base.y+8*i+(bidirectional?3:0)
   const config={...base,x:base.x,y,width,pitch,offset:0,bidirectional,speed}
   const part=planRaster({cols,rows,height,pixels,config},field,emit)
   if(emit)parts.push('('+speed+' mm per min - '+(bidirectional?'alternating':'forward')+')\n'+part.code.slice(0,-3))
  }
 }
 return {code:emit?parts.join('')+'M2\n':null,top:base.y+8*(speeds.length-1)+3+height,
  left:base.x-base.overscan,right:base.x+width+base.overscan}
}

export function correctionKey(profile,speed){
 if(!profile?.id||profile.kind!=='grbl'||!Number.isFinite(speed)||speed<1||speed>100000)throw Error('Choose a GRBL machine and a valid speed.')
 return JSON.stringify(['scan-shift-v1',profile.id,profile.name,profile.field.width,profile.field.height,speed])
}

export function machineKey(p){
 return JSON.stringify([p.kind,p.id,p.name,p.field.width,p.field.height])
}

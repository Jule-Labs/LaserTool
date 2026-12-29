import {diagonalScan} from './diagonal-scan.mjs'
import {installSection} from './section.mjs'
import {installDepthLibrary} from './depth-library.mjs'
import {parseSTL,projectMesh,meshDepth,staircase,surface} from './surface.mjs'
// Grayscale is a count of removals, never an inferred laser power.
export function grid(w,h,width,pitch,levels){
 if(![w,h].every(Number.isFinite)||!Number.isInteger(levels)||w<=0||h<=0||levels<1||levels>48||
    !Number.isFinite(width)||width<.1||width>400||!Number.isFinite(pitch)||pitch<.01||pitch>10)throw Error('Check width, row spacing and slice count.')
 const height=width*h/w,cols=Math.ceil(width/pitch),rows=Math.ceil(height/pitch)
 if(!Number.isFinite(height)||height<=0||height>415||cols*rows*levels>12000000||rows>10000||cols>10000)throw Error('Reduce the dimensions or slices, or increase spacing.')
 return {width,height,cols,rows,levels}
}

function imageFraction(data,i,invert){
 const j=i*4
 if(!data[j+3])return null
 const light=(.2126*data[j]+.7152*data[j+1]+.0722*data[j+2])/255
 return Math.min(1,Math.max(0,(invert?light:1-light)*data[j+3]/255))
}

// Area-weighted mean over the physical footprint of each grid cell.
export function numericMap({samples,width,height},{rows,cols},invert){
 if(samples.length!==width*height*2)throw Error('Depth sample count mismatch.')
 const data=new DataView(samples.buffer,samples.byteOffset,samples.byteLength)
 const sx=width/cols,sy=height/rows
 return i=>{
  const col=i%cols,row=Math.floor(i/cols)
  const x0=col*sx,x1=Math.min(width,(col+1)*sx),y0=row*sy,y1=Math.min(height,(row+1)*sy)
  let sum=0
  for(let y=Math.floor(y0);y<y1;y++){
   const h=Math.min(y1,y+1)-Math.max(y0,y)
   for(let x=Math.floor(x0);x<x1;x++){
    const w=Math.min(x1,x+1)-Math.max(x0,x)
    sum+=w*h*data.getUint16(2*(y*width+x),false)
   }
  }
  const value=Math.min(1,Math.max(0,sum/(65535*sx*sy)))
  return invert?value:1-value
 }
}

export function quantize(data,{cols,rows,levels},invert,mapper){
 if(data.length!==4*cols*rows)throw Error('Invalid depth map.')
 const depth=new Uint8Array(cols*rows)
 for(let i=0;i<depth.length;i++){
  const fraction=imageFraction(data,i,invert)??0
  depth[i]=mapper?mapper.map(fraction):Math.round(levels*fraction)
 }
 return depth
}

export function sliceMap(depth,{cols,rows,width,height,levels},cross,{rotate=false,interlace=false}={}){
 if(depth.length!==cols*rows)throw Error('Invalid depth map size.')
 const slices=[]
 let count=0,length=0
 for(let level=1;level<=levels;level++){
  if(rotate&&level%2===0){
   const runs=diagonalScan(depth,{cols,rows,width,height},level,level%4===2,interlace,10000-count)
   if(!runs.length)break
   const items=runs.map(points=>{
    count++
    length+=Math.hypot(points[1].x-points[0].x,points[1].y-points[0].y)
    return {index:-1,dx:0,dy:0,matrix:[1,0,0,1],draw:{closed:false,points}}
   })
   slices.push({level,items})
   continue
  }
  const vertical=rotate?level%4===3:cross&&level%2===0
  const lines=vertical?cols:rows,n=vertical?rows:cols
  const items=[]
  const step=interlace?2:1
  for(let bank=0;bank<step;bank++)for(let i=bank;i<lines;i+=step){
   const reverse=Math.floor(i/step)%2
   const covered=j=>depth[vertical?j*cols+i:i*cols+j]>=level
   const point=j=>({x:(vertical?i+.5:j)*width/cols,y:height*(1-(vertical?j:i+.5)/rows)})
   const runs=[]
   for(let j=0;j<n;){
    if(!covered(j)){j++;continue}
    const start=j
    while(j<n&&covered(j))j++
    if(++count>10000)throw Error('More than 10,000 scan lines. Reduce slices or use a coarser spacing.')
    const points=[point(start),point(j)]
    length+=(j-start)*(vertical?height/rows:width/cols)
    if(reverse)points.reverse()
    runs.push({index:-1,dx:0,dy:0,matrix:[1,0,0,1],draw:{closed:false,points}})
   }
   items.push(...(reverse?runs.reverse():runs))
  }
  if(!items.length)break
  slices.push({level,items})
 }
 if(!count)throw Error('No material selected. Invert the depth map or choose another image.')
 return {slices,count,length}
}

function shade(canvas,depth,{cols,rows,levels},slice){
 canvas.width=cols;canvas.height=rows
 const ctx=canvas.getContext('2d'),image=ctx.createImageData(cols,rows)
 for(let i=0;i<depth.length;i++){
  const dx=i%cols?depth[i]-depth[i-1]:0,dy=i>=cols?depth[i]-depth[i-cols]:0
  const value=slice?(depth[i]>=slice?226:32):195-98*depth[i]/levels+65*Math.tanh(dx+dy)
  image.data.set([value*.78,value,value*.95,255],i*4)
 }
 ctx.putImageData(image,0,0)
}

export function installRelief(add){
 const d=document.createElement('dialog')
 d.id='reliefDialog';d.className='tool-dialog'
 d.innerHTML=`<div class="dialog-heading"><h2>Relief CAM</h2><button id="cancelRelief">Close</button></div>
 <p>Load an STL facing +Z or a PNG / JPEG depth map, including 16-bit grayscale PNG. Width sets the physical scale.</p>
 <div class="compact-row"><input id="depthFile" type="file" accept=".stl,image/png,image/jpeg"><button id="depthDemo">Try a dome</button><button id="depthSteps">Calibration steps</button></div>
 <p id="surfaceSource" class="muted"></p><div class="reliefGrid"><div>
 <label>Width (mm)<input type="number" id="depthWidth" value="25" step=".1" min=".1" max="400"></label>
 <label>Maximum spacing (mm)<input type="number" id="depthPitch" value=".2" step=".01" min=".01" max="10"></label>
 <label>Depth slices<input type="number" id="depthLevels" value="8" min="1" max="48"></label>
 <label><input id="depthFlip" type="checkbox"> <span id="invertLabel">White removes more</span></label>
 <label><input id="depthCross" type="checkbox" checked> Alternate X and Y scans</label>
 <label><input id="depthRotate" type="checkbox"> Rotate 45° per slice (overrides X/Y)</label>
 <label><input id="depthInterlace" type="checkbox"> Interlace even and odd scan lines</label>
 <label>All slices · mm/min<input type="number" id="depthFeed" min=".01" max="100000" placeholder="Set later"></label>
 <label>All slices · power (%)<input type="number" id="depthPower" min="0" max="100" placeholder="Set later"></label>
 </div><div><div class="compact-row"><button id="viewSurface" aria-pressed="false">3D surface</button><button id="viewMap" aria-pressed="true">Slice viewer</button></div>
 <canvas id="depthView" tabindex="0" aria-label="Shaded relief or selected slice"></canvas>
 <p class="muted" id="orbitHint" hidden>Drag or use arrow keys to rotate. Height exaggerated. Double-click to reset.</p><label id="sliceControls"><span id="depthLabel">Shaded relief</span><input type="range" id="depthSlice" min="0" max="8" value="0"></label></div></div>
 <details id="reliefSections" hidden><summary>Inspect cross-section</summary>
 <div class="compact-row"><label>Along <select id="sectionAxis"><option>X</option><option>Y</option></select></label>
 <input type="range" min="0" max="0" id="sectionPosition" aria-label="Section position"></div>
 <div class="compact-row">
 <label>Reference below top <input type="number" id="sectionDatum" value="0" min="0" step="any"> <span id="sectionUnit"></span></label>
 <label>View <select id="sectionSign"><option value="1">Depth (+ down)</option><option value="-1">Height (+ up)</option></select></label>
 <button id="sectionSave">Save sheet…</button><button id="sectionCSV">Save CSV…</button></div>
 <p id="sectionReadout"  role="status"></p>
 <canvas id="sectionPlot" width="760" height="174" aria-label="Depth below the top reference plane"></canvas>
 <p class="muted"><input aria-label="Sample along section" type="range" id="sectionCursor" min="0">
 <output id="sectionPoint"></output> <span id="sectionSaved" role="status"></span></p>
 <p class="muted">Click the plot to probe a sample. Pink marks three or more sampled STL heights. The reference and sign only change inspection. Gold shows the target, teal shows planned passes or measured means, and gray marks missing samples. Local origin at bottom left.</p></details>
 <p role="status" id="depthInfo"></p>
 <p class="muted">Each slice creates a score layer with output off. Set speed and power after measuring removal on a sample. No Z motion or automatic focus adjustment.</p>
 <button class="primary" id="depthAdd" disabled>Add editable slices</button>`
 document.body.append(d)
 const $=id=>d.querySelector('#'+id)
 const open=document.createElement('button')
 open.id='openRelief';open.textContent='Relief CAM…'
 document.getElementById('editLayers').after(open)
 open.onclick=()=>d.showModal()
 $('cancelRelief').onclick=()=>d.close()
 let source,model,revision=0,projection,orbit=false,yaw=.65,tilt=.57,drag
 const inspect=installSection($)
 const library=installDepthLibrary(d,update)
 const canvas=$('depthView')
 function selectView(value){
  orbit=value
  $('viewSurface').setAttribute('aria-pressed',String(orbit))
  $('viewMap').setAttribute('aria-pressed',String(!orbit))
  $('orbitHint').hidden=!orbit;$('sliceControls').hidden=orbit
  canvas.classList.toggle('orbit',orbit)
  canvas.setAttribute('aria-label',orbit?'Rotatable relief preview':'Shaded relief or selected slice')
  view()
 }
 $('viewSurface').onclick=()=>selectView(true)
 $('viewMap').onclick=()=>selectView(false)
 function rotate(x,y){
  yaw+=x;tilt=Math.max(.12,Math.min(1.47,tilt+y));view()
 }
 canvas.onpointerdown=e=>{
  if(!orbit||!model)return
  canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY]
 }
 canvas.onlostpointercapture=()=>{drag=null}
 canvas.onpointermove=e=>{
  if(!drag||!orbit)return
  rotate((e.clientX-drag[0])*.012,(e.clientY-drag[1])*.009)
  drag=[e.clientX,e.clientY]
 }
 canvas.ondblclick=()=>{yaw=.65;tilt=.57;view()}
 canvas.onkeydown=e=>{
  const delta={ArrowLeft:[-.12,0],ArrowRight:[.12,0],ArrowUp:[0,.1],ArrowDown:[0,-.1]}[e.key]
  if(orbit&&delta){e.preventDefault();rotate(...delta)}
 }
 function use(value){
  model=null;source=value;projection=null
  $('depthSlice').value=0;$('depthFlip').checked=false
  $('depthFlip').disabled=!!value.steps
  $('invertLabel').textContent=value.vertices?'Remove high areas':value.steps?'Fixed step order':'White removes more'
  selectView(true);update()
 }
 function clear(message){
  inspect(null);model=null;$('depthAdd').disabled=true;$('depthInfo').textContent=message
  $('depthView').width=1
 }
 function view(){
  if(!model)return
  if(orbit){surface(canvas,model,yaw,tilt);return}
  const level=$('depthSlice').valueAsNumber
  $('depthLabel').textContent=level?'Slice '+level+' · light areas scanned':'Shaded relief'
  shade($('depthView'),model.depth,model.config,level)
 }
 function update(){
  clear('Choose a map or try the demo.')
  $('surfaceSource').textContent=''
  if(!source)return
  try{
   const config=grid(source.width,source.height,$('depthWidth').valueAsNumber,$('depthPitch').valueAsNumber,$('depthLevels').valueAsNumber)
   config.feed=$('depthFeed').value===''?null:$('depthFeed').valueAsNumber
   config.power=$('depthPower').value===''?null:$('depthPower').valueAsNumber
   if(config.feed!==null&&!(config.feed>0&&config.feed<=100000)||config.power!==null&&!(config.power>=0&&config.power<=100))throw Error('Check speed and power.')
   const {cols,rows,width,height}=config
   const mapper=library.mapper(config,source.steps)
   const invert=$('depthFlip').checked
   let depth,fraction
   if(source.vertices){
    if(!projection||projection.rows!==rows||projection.cols!==cols)
     projection={...projectMesh(source,config),rows,cols}
    const {z,low,high}=projection
    fraction=i=>Number.isFinite(z[i])?(invert?z[i]-low:high-z[i])/(high-low):null
    depth=meshDepth(projection,config.levels,invert,mapper)
    $('surfaceSource').textContent=(source.vertices.length/9).toLocaleString()+' triangles · Top surface only. Hidden faces and undercuts are omitted. Visible height range maps to the slice count.'
    $('surfaceSource').textContent+=' '+projection.hidden+' cells with at least three distinct intersections.'
   }else if(source.samples){
    fraction=numericMap(source,config,invert)
    depth=new Uint8Array(rows*cols)
    for(let i=0;i<depth.length;i++){
     const v=fraction(i)
     depth[i]=mapper?mapper.map(v):Math.round(v*config.levels)
    }
    $('surfaceSource').textContent='16-bit grayscale · '+source.width+' × '+source.height+' · numeric samples averaged over each cell · '+(invert?'white':'black')+' removes most.'
   }else if(source.steps){
    depth=staircase(config)
    fraction=i=>depth[i]/config.levels
    $('surfaceSource').textContent='Left to right · 1 to '+config.levels+' exposures. Measure each band from an untouched reference after processing.'
   }else{
    const c=document.createElement('canvas');c.width=cols;c.height=rows
    const ctx=c.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(source,0,0,cols,rows)
    const data=ctx.getImageData(0,0,cols,rows).data
    fraction=i=>imageFraction(data,i,invert)
    depth=quantize(data,config,invert,mapper)
    $('surfaceSource').textContent='Black removes the most by default. Transparent pixels are skipped.'
   }
   const rotate=$('depthRotate').checked,interlace=$('depthInterlace').checked
   const {slices,count,length}=sliceMap(depth,config,$('depthCross').checked,{rotate,interlace})
   model={slices,config,depth,fraction,mapper,sourceId:revision,stacked:projection?.stacked,
    name:$('depthFile').files[0]?.name||(source.steps?'Calibration steps':'Dome'),invert}
   inspect(model)
   $('depthSlice').max=slices.length
   $('depthInfo').textContent=width+' × '+height.toFixed(2)+' mm · '+cols+' × '+rows+' samples · '+slices.length+' layers · '+count+' lines · '+length.toFixed(1)+' mm'
   if(rotate)$('depthInfo').textContent+=' · 0° / 45° / 90° / 135°'
   if(interlace)$('depthInfo').textContent+=' · interlaced'
   if(mapper){
    const {worst,spread}=mapper.summary()
    $('depthInfo').textContent+=' · '+config.coupon+' · worst quantization error '+worst.toFixed(2)+' µm · widest observed range '+spread.toFixed(2)+' µm. Verify material, optics, machine and focus independently.'
   }
   view();$('depthAdd').disabled=false
  }catch(e){clear(e.message)}
 }
 d.oninput=e=>{
  $('depthCross').disabled=$('depthRotate').checked
  if(e.target===$('depthSlice'))view()
  else if(e.target!==$('depthFile'))update()
 }
 $('depthFile').onchange=async()=>{
  const token=++revision,file=$('depthFile').files[0]
  source?.close?.();source=null;projection=null;$('surfaceSource').textContent='';clear('Reading image…')
  try{
   if(file&&/\.stl$/i.test(file.name)){
    if(file.size>16000000)throw Error('Choose an STL up to 16 MB.')
    const bytes=await file.arrayBuffer()
    if(token===revision)use(parseSTL(bytes))
    return
   }
   if(!file||!['image/png','image/jpeg'].includes(file.type)||file.size>16000000)throw Error('Choose an STL, PNG or JPEG up to 16 MB.')
   const header=new Uint8Array(await file.slice(0,26).arrayBuffer())
   if(token!==revision)return
   if(header[0]===137&&header[1]===80&&header[24]===16){
    if(header[25]!==0)throw Error('Convert 16-bit color or alpha to grayscale without transparency for numeric depth.')
    const bytes=new Uint8Array(await file.arrayBuffer())
    if(token!==revision)return
    const gray=await window.laserTool.study('decode-depth',bytes)
    if(token===revision)use(gray)
    return
   }
   const bitmap=await createImageBitmap(file)
   if(token!==revision){bitmap.close();return}
   if(bitmap.width*bitmap.height>25000000){bitmap.close();throw Error('Reduce the image to 25 megapixels or less.')}
   use(bitmap)
  }catch(e){if(token===revision){source=null;$('surfaceSource').textContent='';clear(e.message)}}
 }
 $('depthSteps').onclick=()=>{
  revision++;source?.close?.();$('depthFile').value=''
  use({steps:true,width:3,height:1})
 }
 $('depthDemo').onclick=()=>{
  revision++;source?.close?.();$('depthFile').value=''
  source=document.createElement('canvas');source.width=source.height=256
  const ctx=source.getContext('2d'),g=ctx.createRadialGradient(128,128,0,128,128,116)
  g.addColorStop(0,'white');g.addColorStop(.55,'#ccc');g.addColorStop(1,'black')
  ctx.fillStyle=g;ctx.fillRect(0,0,256,256);use(source)
 }
 $('depthAdd').onclick=()=>{
  if(!model)return
  try{add(model.slices,model.config);d.close()}catch(e){$('depthInfo').textContent=e.message}
 }
 d.onclose=()=>{library.clear();$('depthPower').value='';$('depthFeed').value='';revision++;source?.close?.();source=null;projection=null;$('depthFile').value='';clear('Choose a map or try the demo.')}
 update()
}

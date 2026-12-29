import {defaults,settings,geometry,tones,planRaster,scanTest,correctionKey,machineKey} from './raster.mjs'

import {attachImage,imageJob} from './study-image.mjs'
export function installRaster(profile,study){
 const d=document.createElement('dialog')
 d.id='rasterEditor'
 const trigger=document.createElement('button')
 trigger.id='openRaster';trigger.textContent='Raster engraving…'
 document.getElementById('openRelief').after(trigger)
 const controls=(items)=>items.map(([id,label])=>'<label>'+label+'<input id="ras_'+id+'" type="number" step="any"></label>').join('')
 d.innerHTML=`<div class="dialog-heading"><h2>Raster engraving</h2><button id="rasClose">Close</button></div>
 <div class="compact-row"><button id="rasLoad">Open image or raster job…</button><button id="rasDemo">Test tones</button><button id="rasSave">Save raster job…</button><button id="rasReset">Reset settings</button><button id="rasRestore" disabled>Restore previous</button></div>
 <p id="rasName" class="muted"></p>
 <div class="rasGrid"><div>
 <div class="rasFields">
 <label>Mode<select id="ras_method"><option value="gray">Grayscale</option><option value="threshold">Threshold</option><option value="floyd">Floyd–Steinberg</option><option value="atkinson">Atkinson</option></select></label>
 <label>Rotate clockwise<select id="ras_rotation"><option>0</option><option>90</option><option>180</option><option>270</option></select></label>
 ${controls([['width','Width · mm'],['pitch','Max interval · mm'],['x','Left X · mm'],['y','Bottom Y · mm'],['speed','Speed · mm/min'],['power','Max power · %'],['overscan','Overscan per end · mm'],['offset','Reverse shift · mm']])}
 </div>
 <div class="compact-row"><label><input id="ras_bidirectional" type="checkbox">Alternating</label><label><input id="ras_air" type="checkbox">Air</label><label><input id="ras_invert" type="checkbox">Negative</label></div>
 <details open><summary>Tone</summary><div class="rasFields">
 ${controls([['brightness','Brightness ±100'],['contrast','Contrast ±100'],['gamma','Gamma'],['threshold','Ink threshold']])}</div></details>
 <details><summary>Crop original · % removed</summary><div class="rasFields">
 ${controls([['left','Left'],['right','Right'],['top','Top'],['bottom','Bottom']])}</div></details>
 <details id="scanTest"><summary>Scan calibration</summary>
 <p>One pair per speed, bottom to top. Lower band scans forward only. Upper band alternates. Each band has eight rows, spaced 0.2 mm. No correction applied.</p>
 <label>Speeds · mm/min<input id="scanSpeeds" value="600 1200 2400"></label>
 <p id="scanExtent"></p><button id="scanExport">Export calibration file…</button>
 <p>Measure the reverse row edge relative to the forward edge. Right is positive. Save the opposite shift for the current machine and exact editor speed.</p>
 <label>Reverse minus forward · mm<input id="scanError" type="number" step=".01"></label>
 <button id="scanStore">Save correction</button>
 <p id="scanMatch"></p>
 <div class="compact-row"><button id="scanApply">Apply saved shift</button><button id="scanDelete">Forget correction</button></div>
 </details>
 </div><div>
 <div class="compact-row"><button id="rasFit">Fit</button><button id="rasActual">1 pixel per cell</button><button id="rasBed">Bed & travel</button></div>
 <div id="rasViewport"><canvas id="rasCanvas" aria-label="Processed engraving pixels"></canvas></div>
 <p id="rasSize"></p><p id="rasInfo" role="status"></p>
 <p class="muted">Image-only export uses absolute G54 coordinates without vector layers or stock limits. Adding or replacing a study image turns its output off. Check clamps, starting travel and overscan separately. Experimental GRBL M4 file only.</p>
 <button class="primary" id="rasExport" disabled>Export image only…</button> <button id="rasAttach" disabled>Add to study</button>
 <p id="rasStatus" role="status"></p></div></div>`
 document.body.append(d)
 const $=id=>d.querySelector('#'+id),field=k=>$('ras_'+k),canvas=$('rasCanvas'),ctx=canvas.getContext('2d')
 let source,file,plan,view='fit',timer,busy=false
 const status=s=>$('rasStatus').textContent=s
 let previous,binding,modified=false
 function remember(){
  if(!file)return
  const config={}
  for(const key of Object.keys(defaults))config[key]=typeof defaults[key]==='boolean'?field(key).checked:field(key).value
  previous={...file,config,binding,modified}
 }
 function checkMachine(){
  const key=machineKey(profile())
  if(file&&binding!==key){
   field('offset').value='0';field('power').value='0';field('air').checked=false
   $('scanError').value=''
   modified=true
   status('Machine changed or unknown. Power and reverse shift reset to zero, air off. Review speed and placement.')
  }
  binding=key
 }
 function scaleView(){
  for(const mode of ['Fit','Actual','Bed'])$('ras'+mode).setAttribute('aria-pressed',String(view===mode.toLowerCase()))
  if(!plan)return
  const box=$('rasViewport')
  const ratio=view==='bed'?canvas.width/canvas.height:plan.config.width/plan.height
  const w=Math.min(box.clientWidth,box.clientHeight*ratio)
  canvas.style.width=(view==='actual'?plan.cols:w)+'px'
  canvas.style.height=(view==='actual'?plan.rows:w/ratio)+'px'
 }
 new ResizeObserver(scaleView).observe($('rasViewport'))
 const read=()=>settings(Object.fromEntries(Object.keys(defaults).map(k=>[k,typeof defaults[k]==='boolean'?field(k).checked:k==='method'?field(k).value:field(k).value===''?NaN:Number(field(k).value)])))
 function write(c){
  $('scanError').value=''
  for(const k of Object.keys(defaults)){
   if(typeof defaults[k]==='boolean')field(k).checked=c[k]
   else field(k).value=c[k]
  }
 }
 function paint(){
  if(!plan){scaleView();return}
  const {pixels,cols,rows,config:c,height}=plan
  const image=document.createElement('canvas');image.width=cols;image.height=rows
  const g=image.getContext('2d'),data=g.createImageData(cols,rows),peak=Math.round(c.power*10)
  for(let i=0;i<pixels.length;i++){
   const v=255-(peak?Math.round(pixels[i]*peak/255)*255/peak:pixels[i]),j=i*4
   data.data[j]=data.data[j+1]=data.data[j+2]=v;data.data[j+3]=255
  }
  g.putImageData(data,0,0)
  canvas.className=view
  if(view!=='bed'){
   canvas.width=cols;canvas.height=rows;ctx.drawImage(image,0,0)
   scaleView()
   return
  }
  const bed=profile().field,scale=800/Math.max(bed.width,bed.height)
  canvas.width=Math.ceil(bed.width*scale);canvas.height=Math.ceil(bed.height*scale);scaleView()
  ctx.fillStyle='#32443e';ctx.fillRect(0,0,canvas.width,canvas.height)
  const y=(bed.height-c.y-height)*scale,shift=c.bidirectional&&rows>1?c.offset:0
  ctx.drawImage(image,c.x*scale,y,c.width*scale,height*scale)
  ctx.strokeStyle='#ffcb59';ctx.lineWidth=2
  ctx.strokeRect((c.x-c.overscan+Math.min(0,shift))*scale,y,(c.width+c.overscan*2+Math.abs(shift))*scale,height*scale)
 }
 const speeds=()=>$('scanSpeeds').value.trim().split(/[ ,]+/).map(Number)
 function testPanel(){
  const p=profile()
  $('scanExport').disabled=$('scanStore').disabled=$('scanApply').disabled=$('scanDelete').disabled=true
  $('scanMatch').textContent=''
  try{
   const speed=field('speed').valueAsNumber,key=correctionKey(p,speed)
   const saved=localStorage.getItem(key),shift=Number(saved)
   const exists=saved!==null&&Number.isFinite(shift)&&Math.abs(shift)<=3
   $('scanMatch').textContent=p.name+' · '+speed+' mm/min · '+(exists?'saved shift '+shift+' mm':'no correction saved')
   $('scanApply').disabled=$('scanDelete').disabled=!exists
   $('scanStore').disabled=false
   const c=read(),box=scanTest({config:c,speeds:speeds()},p.field)
   $('scanExtent').textContent='Test uses '+c.power+'% maximum · air '+(c.air?'on':'off')+' · X '+box.left.toFixed(2)+'…'+box.right.toFixed(2)+' mm · Y '+c.y+'…'+box.top.toFixed(2)+' mm'
   $('scanExport').disabled=false
  }catch(e){$('scanExtent').textContent=e.message}
 }
 $('scanExport').onclick=()=>action(async()=>{
  const saved=await window.laserTool.study('raster-calibration',{profile:profile().id,binding:machineKey(profile()),config:read(),speeds:speeds()})
  if(saved)status('Exported '+saved)
 })
 function correction(mode){
  try{
   const key=correctionKey(profile(),field('speed').valueAsNumber)
   if(mode==='save'){
    const v=$('scanError').valueAsNumber
    if(!Number.isFinite(v)||Math.abs(v)>3)throw Error('Enter a measured error within ±3 mm.')
    localStorage.setItem(key,String(-v))
    $('scanError').value=''
    status('Saved. Choose Apply saved shift to use it.')
   }else if(mode==='apply'){
    const value=localStorage.getItem(key)
    if(value===null)throw Error('No matching correction.')
    field('offset').value=value;field('bidirectional').checked=true
    modified=true;status('Shift applied to alternating rows.')
   }else{
    localStorage.removeItem(key)
    status('Saved correction removed. Check the current job shift separately.')
   }
   render()
  }catch(e){status(e.message)}
 }
 $('scanStore').onclick=()=>correction('save')
 $('scanApply').onclick=()=>correction('apply')
 $('scanDelete').onclick=()=>correction('delete')
 function render(){
  checkMachine()
  testPanel()
  $('rasRestore').disabled=!previous
  clearTimeout(timer);plan=null;$('rasExport').disabled=true;$('rasSave').disabled=!source
  $('rasSize').textContent='';canvas.width=1;canvas.height=1
  const p=profile()
  $('rasName').textContent=(file?.name||'Choose a PNG or JPEG')+(modified?' · unsaved settings':'')+' · '+p.name+' · '+p.field.width+' × '+p.field.height+' mm'+(p.kind==='grbl'?'':' · Preview only. Select a GRBL machine in Setup to export.')
  scaleView()
  field('threshold').disabled=field('method').value!=='threshold'
  field('offset').disabled=!field('bidirectional').checked
  $('rasInfo').textContent=''
  $('rasAttach').disabled=true
  $('rasAttach').textContent=study.current().image?'Replace study image':'Add to study'
  if(!source)return
  try{
   const config=read(),{sx,sy,sw,sh,height,cols,rows}=geometry(source.width,source.height,config)
   const image=document.createElement('canvas');image.width=cols;image.height=rows
   const g=image.getContext('2d'),swap=config.rotation%180!==0,w=swap?rows:cols,h=swap?cols:rows
   g.imageSmoothingQuality='high';g.translate(cols/2,rows/2);g.rotate(config.rotation*Math.PI/180)
   g.drawImage(source,sx,sy,sw,sh,-w/2,-h/2,w,h)
   const pixels=tones(g.getImageData(0,0,cols,rows).data,cols,rows,config)
   plan={config,cols,rows,height,pixels,profile:p.id,binding:machineKey(p)}
   paint()
   $('rasAttach').disabled=busy||!study.ready()||p.kind!=='grbl'
   $('rasSize').textContent=config.width+' × '+height.toFixed(3)+' mm · '+cols+' × '+rows+' cells · row interval '+(height/rows).toFixed(4)+' mm'
   const r=planRaster(plan,p.field)
   if(p.kind!=='grbl')throw Error('Choose a GRBL profile in Setup before exporting.')
   $('rasInfo').textContent=r.scans+' scans · '+r.blocks.toLocaleString()+' runs · X travel '+r.left.toFixed(3)+'…'+r.right.toFixed(3)+' mm · '+r.seconds.toFixed(1)+' s at feed, excluding transfers and acceleration.'
   $('rasExport').disabled=busy
  }catch(e){$('rasInfo').textContent=e.message}
 }
 async function action(fn){
  if(busy)return
  busy=true;status('');d.inert=true
  try{await fn()}catch(e){status(e.message)}
  finally{busy=false;d.inert=false;render()}
 }
 async function load(next){
  const decoded=await createImageBitmap(new Blob([next.bytes]))
  try{if(decoded.width*decoded.height>25000000)throw Error("Use an image up to 25 megapixels.")}catch(e){decoded.close();throw e}
  remember()
  binding=next.binding===undefined?machineKey(profile()):next.binding
  modified=!!next.modified
  source?.close();source=decoded;file=next;write(next.config)
 }
 $('rasLoad').onclick=()=>action(async()=>{
  const next=await window.laserTool.study('raster-open')
  if(next)await load({...next,config:settings(next.config||defaults)})
 })
 $('rasDemo').onclick=()=>action(async()=>{
  const c=document.createElement('canvas');c.width=320;c.height=160
  const g=c.getContext('2d'),grad=g.createLinearGradient(0,0,320,0)
  grad.addColorStop(0,'black');grad.addColorStop(1,'white');g.fillStyle=grad;g.fillRect(0,0,320,110)
  for(let i=0;i<10;i++){g.fillStyle='hsl(0 0% '+i*100/9+'%)';g.fillRect(i*32,110,32,50)}
  const blob=await new Promise(r=>c.toBlob(r))
  await load({name:'Test tones',bytes:new Uint8Array(await blob.arrayBuffer()),config:defaults})
 })
 $('rasSave').onclick=()=>action(async()=>{
  if(await window.laserTool.study('raster-save',{bytes:file.bytes,config:read(),binding})){modified=false;status('Saved editable raster job with original image.')}
 })
 $('rasExport').onclick=()=>action(async()=>{
  if(!plan)return
  const saved=await window.laserTool.study('raster-export',plan)
  if(saved){
   const {scans,marked,maxRowBytesPerSecond:rate}=saved.audit
   status('Exported '+saved.name+' · verified '+scans+' scans and '+marked.toLocaleString()+' marked cells · densest row '+rate.toLocaleString()+' bytes/s at feed.'+(rate>11520?' Exceeds 115200 baud at 8N1. Streaming can stall.':''))
  }
 })
 $('rasReset').onclick=()=>{remember();modified=!!file;write(defaults);status('');render()}
 $('rasRestore').onclick=()=>action(async()=>{if(previous)await load(previous)})
 for(const mode of ['Fit','Actual','Bed'])$('ras'+mode).onclick=()=>{view=mode.toLowerCase();paint()}
 d.oninput=e=>{
  if(e.target===field('speed')){field('offset').value='0';$('scanError').value=''}
  if(e.target.closest('#scanTest')){testPanel();return}
  modified=!!file
  $('scanExport').disabled=true
  plan=null;$('rasAttach').disabled=$('rasExport').disabled=true;status('');clearTimeout(timer);timer=setTimeout(render,100)}
 d.oncancel=e=>{if(busy)e.preventDefault()}
 $('rasClose').onclick=()=>d.close()
 d.onclose=()=>{clearTimeout(timer);plan=null}
 trigger.onclick=()=>{status('');d.showModal();render()}
 write(defaults)
 const panel=document.createElement('div')
 panel.id='studyImage'
 panel.innerHTML=`<strong id="imageTitle"></strong>
 <div class="compact-row"><label><input type="checkbox" id="imageEnable"> Output first</label>
 <button id="imageEdit">Edit image</button><button id="imageRemove">Remove</button></div>
 <span id="imagePlacement"></span>`
 document.getElementById('layerRows').before(panel)
 const ui=id=>panel.querySelector('#'+id)
 function refresh(){
  const image=study.current().image
  panel.hidden=!image
  if(!image)return
  ui('imageTitle').textContent=image.name
  ui('imageEnable').checked=image.enabled
  const {x,y,width}=image.config
  ui('imagePlacement').textContent=width+' × '+image.height.toFixed(2)+' mm · X '+x+' Y '+y+(image.enabled?' · GRBL file only':' · output off')
  for(const control of panel.querySelectorAll('input,button'))control.disabled=!study.ready()
 }
 ui('imageEnable').onchange=()=>{
  const enabled=ui('imageEnable').checked
  study.edit(()=>{study.current().image.enabled=enabled})
 }
 ui('imageRemove').onclick=()=>study.edit(()=>{delete study.current().image})
 ui('imageEdit').onclick=()=>{
  d.showModal()
  action(()=>load(imageJob(study.current().image)))
 }
 $('rasAttach').onclick=()=>{
  if(!plan||!study.ready())return
  try{
   const image=attachImage(file,plan)
   study.edit(()=>{study.current().image=image})
   const error=document.getElementById('artworkError').textContent
   if(error)throw Error(error)
   modified=false;d.close();document.getElementById('layersTab').click()
   study.fit()
   document.getElementById('placementStatus').textContent='Study image updated · Output off. Enable Output first in Layers to include it.'
  }catch(e){status(e.message)}
 }
 return {refresh}
}

import {detect,calibrate,rectify} from './bed-calibration.mjs'
const $=id=>document.getElementById(id)
const video=$('bedVideo'),dialog=$('usbDialog'),overlay=$('markerOverlay'),check=$('planeCheck')
const result=$('calibrationResult'),tools=$('bedPhotoTools'),placeButton=$('photoPlace')
function cameraKey(){
 const id=video.srcObject?.getVideoTracks()[0]?.getSettings().deviceId
 if(!id||$('cameraBadge').dataset.live!=='true')return ''
 return JSON.stringify(['bed-v1',$('machineChoice').value,id,video.videoWidth,video.videoHeight])
}
function frame(){
 if(!cameraKey()||video.readyState<2)throw Error('Start the camera and wait for live video.')
 const c=document.createElement('canvas')
 c.width=video.videoWidth;c.height=video.videoHeight
 const g=c.getContext('2d')
 g.drawImage(video,0,0)
 return g.getImageData(0,0,c.width,c.height)
}
function showMarkers(image,tags){
 overlay.width=image.width;overlay.height=image.height
 const g=overlay.getContext('2d')
 g.putImageData(image,0,0)
 for(const {pixel:[x,y],id} of tags){
  g.fillStyle='#153c37';g.beginPath();g.arc(x,y,15,0,Math.PI*2);g.fill()
  g.font='bold 17px sans-serif';g.textAlign='center';g.fillStyle='#a8ffcb';g.fillText(id+1,x,y+6)
 }
 overlay.hidden=false
}
export function installBedCamera({fit,draw,canvas,ready,absolute,setAbsolute,place}){
 let key='',model=null,photo=null,captured=0,placing=false,timeout
 const note=(s,bad=false)=>{result.textContent=s;result.dataset.error=String(bad)}
 const report=()=>model.count+'/16 tags · Check RMS '+model.rms.toFixed(2)+' mm · Worst '+model.max.toFixed(2)+' mm'
 function hideMarkers(){clearTimeout(timeout);overlay.hidden=true}
 function sync(){
  const next=cameraKey()
  if(key!==next){
   key=next;model=null;check.checked=false;hideMarkers()
   if(key){
    try{
     const m=JSON.parse(localStorage.getItem(key))
     if(m?.matrix?.length===8&&m.matrix.every(Number.isFinite)&&m.width===video.videoWidth&&m.height===video.videoHeight&&Number.isFinite(m.k)&&m.max<=3&&m.rms<=1.5&&m.count>=12)model=m
    }catch{}
   }
   note(model?'Saved · '+report():'Start video and detect the printed target.')
  }
  const offline=$('usbStop').disabled
  const allowed=offline&&ready()
  if(!allowed)check.checked=false
  $('detectBed').disabled=!key||!allowed
  $('clearCalibration').disabled=!model||!offline
  $('cameraPDF').disabled=$('cameraSVG').disabled=!offline
  check.disabled=!allowed||!model
  $('captureBed').textContent=absolute()?'Use bed snapshot':'Use snapshot + absolute placement'
  $('captureBed').disabled=!allowed||!model||!check.checked
  if(!offline)note('Disconnect USB before calibration or positioning.')
  else if(!allowed)note('Select the 400 × 415 mm GRBL profile.')
  else if(!key)note('Start the camera to detect the target or load a saved calibration.')
  else if(!model&&result.dataset.error!=='true')note('Ready to detect the target.')
  else if(model&&result.textContent.startsWith('Disconnect USB'))note('Saved · '+report())
 }
 for(const id of ['cameraBadge','usbStop'])new MutationObserver(sync).observe($(id),{attributes:true,attributeFilter:['data-live','disabled']})
 $('calibration').addEventListener('toggle',sync)
 check.onchange=()=>{hideMarkers();sync()}
 for(const format of ['pdf','svg'])$('camera'+format.toUpperCase()).onclick=async()=>{
  if(!$('usbStop').disabled)return
  try{
   if(await window.laserTool.study('camera-target',format))note('Target saved. Print at actual size and check dimensions.')
  }catch(e){note(e.message,true)}
 }
 $('detectBed').onclick=()=>{
  sync()
  if($('detectBed').disabled)return
  check.checked=false
  try{
   const image=frame(),tags=detect(image)
   hideMarkers()
   showMarkers(image,tags)
   timeout=setTimeout(hideMarkers,4000)
   model=calibrate(tags,image.width,image.height)
   localStorage.setItem(key,JSON.stringify(model))
   clear()
   note(report()+' · Saved. Remove the target before capture.')
  }catch(e){
   model=null
   try{localStorage.removeItem(key)}catch{}
   note(e.message,true)
  }
  sync()
 }
 $('clearCalibration').onclick=()=>{
  if(key)localStorage.removeItem(key)
  model=null;check.checked=false;hideMarkers();clear();sync();note('Calibration removed.')
 }
 $('captureBed').onclick=()=>{
  sync()
  if($('captureBed').disabled)return
  try{
   const image=frame(),c=document.createElement('canvas')
   c.width=800;c.height=830
   const g=c.getContext('2d'),out=g.createImageData(c.width,c.height)
   rectify(image,model,out);g.putImageData(out,0,0)
   if(!absolute())setAbsolute()
   if(!absolute())throw Error('Unable to apply absolute bed placement.')
   photo=c;captured=Date.now()
   $('photoTime').textContent='Snapshot '+new Date().toLocaleTimeString()
   tools.hidden=false
   check.checked=false
   dialog.close()
   fit();draw()
  }catch(e){note(e.message,true)}
 }
 function mode(on){
  placing=on
  placeButton.setAttribute('aria-pressed',String(on))
  placeButton.textContent=on?'Click bed · Esc cancels':'Place centre'
  canvas.classList.toggle('placingPhoto',on)
 }
 function clear(){mode(false);photo=null;tools.hidden=true;draw()}
 $('photoAlpha').oninput=draw
 $('photoClear').onclick=clear
 placeButton.onclick=()=>mode(!placing)
 window.addEventListener('keydown',e=>{if(placing&&e.key==='Escape'){mode(false);e.stopImmediatePropagation()}},true)
 window.addEventListener('pointerdown',e=>{
  if(!placing)return
  if(e.target!==canvas){if(!tools.contains(e.target))mode(false);return}
  if(e.button!==0)return
  e.preventDefault();e.stopImmediatePropagation()
  mode(false)
  if(!photo||!ready()||Number($('photoAlpha').value)===0)return
  try{place(e)}catch(error){$('photoTime').textContent=error.message}
 },true)
 dialog.addEventListener('close',()=>{hideMarkers();check.checked=false})
 return {clear,snapshot:()=>({photo,captured}),paint(ctx,origin,scale,placement){
  if(!photo)return
  tools.hidden=placement!=='bed'
  if(tools.hidden){mode(false);return}
  ctx.save()
  ctx.globalAlpha=Number($('photoAlpha').value)/100
  ctx.drawImage(photo,origin.x,origin.y,400*scale,415*scale)
  ctx.restore()
 }}
}

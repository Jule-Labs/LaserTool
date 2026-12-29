// Display only. Camera events never send machine commands or edit the study.
const $=id=>document.getElementById(id)
const dialog=$('usbDialog'),panel=$('cameraPanel'),video=$('bedVideo')
const source=$('cameraDevice'),toggle=$('cameraToggle'),badge=$('cameraBadge'),info=$('cameraInfo')
const devices=navigator.mediaDevices
let generation=0,listing=0,active=false,frame,watchdog
function status(text,description,error=false){
 badge.textContent=text
 badge.dataset.live=String(text==='Live')
 info.textContent=description
 info.dataset.error=String(error)
}
function release(stream){
 for(const track of stream?.getTracks()??[])track.stop()
}
function stop(reason){
 generation++
 active=false
 clearTimeout(watchdog)
 if(frame!==undefined)video.cancelVideoFrameCallback(frame)
 video.pause()
 release(video.srcObject)
 video.srcObject=null
 toggle.textContent='Start camera'
 status('Off',reason||'Local video only · No audio or recording',!!reason)
}
async function list(){
 const token=++listing
 if(!devices?.enumerateDevices)return
 try{
  const cameras=(await devices.enumerateDevices()).filter(d=>d.kind==='videoinput'&&d.deviceId)
  if(token!==listing||panel.hidden||!dialog.open)return
  const selected=video.srcObject?.getVideoTracks()[0]?.getSettings().deviceId||source.value
  source.replaceChildren(new Option('Default camera',''),...cameras.map((d,i)=>new Option(d.label||'Camera '+(i+1),d.deviceId)))
  if(cameras.some(d=>d.deviceId===selected))source.value=selected
 }catch{/* The default device can still be requested. */}
}
const errors={
 NotAllowedError:'Allow camera access for LaserTool in system privacy settings, then retry.',
 NotReadableError:'Camera unavailable. Close other camera apps and retry.',
 NotFoundError:'No camera found. Connect a webcam and retry.',
 OverconstrainedError:'Camera disconnected. Select another source and retry.',
 AbortError:'Camera interrupted. Try again.'
}
async function start(){
 stop()
 if(!devices?.getUserMedia)return stop('Camera access is unavailable on this system.')
 const token=generation
 const current=()=>token===generation&&dialog.open&&!panel.hidden
 active=true
 toggle.textContent='Cancel'
 status('Starting','Waiting for video…')
 try{
  const stream=await devices.getUserMedia({video:{
   ...(source.value?{deviceId:{exact:source.value}}:{}),
   width:{ideal:1280},height:{ideal:720},frameRate:{ideal:24,max:30}
  },audio:false})
  if(!current()){release(stream);return}
  video.srcObject=stream
  const track=stream.getVideoTracks()[0]
  track.onended=()=>{if(current()){stop('Camera disconnected. Check the cable and retry.');list()}}
  toggle.textContent='Stop camera'
  const stalled=()=>{if(current())status('Stalled','No new frames. Check the camera directly.',true)}
  watchdog=setTimeout(stalled,4000)
  await video.play()
  if(!current())return
  list()
  const tick=()=>{
   if(!current())return
   if(badge.dataset.live!=='true')status('Live',video.videoWidth+' × '+video.videoHeight+' · Uncalibrated view · Video may lag')
   clearTimeout(watchdog)
   watchdog=setTimeout(stalled,2500)
   frame=video.requestVideoFrameCallback(tick)
  }
  frame=video.requestVideoFrameCallback(tick)
 }catch(error){
  if(current()){stop(errors[error.name]||'Unable to open the camera. Check the source and retry.');list()}
 }
}
function view(camera){
 panel.hidden=!camera
 $('bedPlan').hidden=camera
 $('bedMap').setAttribute('aria-pressed',String(!camera))
 $('bedCamera').setAttribute('aria-pressed',String(camera))
 if(camera)list()
 else stop()
}
$('bedMap').onclick=()=>view(false)
$('bedCamera').onclick=()=>view(true)
toggle.onclick=()=>active?stop():start()
source.onchange=()=>{if(active)start()}
devices?.addEventListener('devicechange',()=>{if(!panel.hidden&&dialog.open)list()})
dialog.addEventListener('close',()=>view(false))
window.addEventListener('pagehide',()=>stop())

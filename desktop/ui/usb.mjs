import {recorder} from './run-report.mjs'
import {engravingReview} from './engrave.mjs'
import {inside,route,progressPercent} from './usb-path.mjs'
const $=id=>document.getElementById(id)
const api=window.laserTool,dialog=$('usbDialog'),ports=$('usbPorts'),arm=$('usbArm')
const directions=[...dialog.querySelectorAll('[data-step]')]
const message=text=>{$('usbInfo').textContent=text}
let connected=false,busy=false,verified=false,log=[],timer,position,origin,review,holding,running,done=0,revision=0,preparing=false
const startMode=$('usbStart'),anchor=$('usbAnchor'),feed=$('usbFeed')
anchor.replaceChildren(...[...$('placementAnchor').options].map(o=>new Option(o.text,o.value)))
anchor.value='bottom-left'
const pauseButton=$('usbPause'),delivery=$('usbDelivery')
const task=$('usbTask'),laser=()=>task.value==='laser'
const evidence=recorder()
let reviewedPlan
function reportStatus(){
 const last=evidence.last()
 $('lastEngraving').hidden=!last
 $('saveEvidence').disabled=!last||connected
 if(!last)return
 const q=last.flow
 $('runEvidence').textContent=last.outcome+' · '+(last.elapsedMs/1000).toFixed(2)+' s · '+last.pauses+' pauses · '+last.idleSamples+' Idle samples'+(q?' · '+q.midStrokeIdle+' mid-stroke Idle · '+q.peakBytes+' bytes peak':' · no flow sample')
}
$('saveEvidence').onclick=async()=>{
 if(!evidence.last()||connected)return
 try{
  const result=await api.study('save-run-evidence',evidence.last())
  $('evidenceStatus').textContent=result?'Report saved locally.':'Save cancelled.'
 }catch(error){$('evidenceStatus').textContent=error.message}
}
let checkedJob=0,armed=false,arming=false,abortPending=false
function disarm(){checkedJob=0;armed=false}
const queued=()=>['buffered','stream','engrave'].includes(running)
let pauseWanted=false,resumeIndex=null
function render(){
 task.disabled=!!running||preparing||arming||!!holding
 $('laserPanel').hidden=!laser()
 $('motionPanel').hidden=laser()
 $('usbStop').textContent=running==='engrave'?'Abort & disconnect':laser()?'Disconnect':'Cancel jog & disconnect'
 $('laserDelivery').disabled=busy||preparing||!!running
 $('laserReview').disabled=busy||preparing||(connected&&(!verified||!position))
 $('laserReview').textContent=connected?'Review job':'Preview offline'
 $('laserArm').disabled=!checkedJob||!verified||busy||preparing||armed
 $('laserStart').disabled=!armed||!checkedJob||busy||preparing||!verified
 $('laserPlan').textContent=review?.summary||'Review the job before arming.'

 delivery.disabled=!!running||preparing
 pauseButton.hidden=!queued()
 pauseButton.disabled=pauseWanted&&resumeIndex===null
 pauseButton.textContent=resumeIndex!==null?'Resume':pauseWanted?'Pausing…':'Pause'
 ports.disabled=$('usbRefresh').disabled=connected||busy
 $('usbConnect').disabled=busy||preparing||connected||!ports.value
 $('usbStop').disabled=!connected
 $('usbInspect').disabled=!connected||busy||preparing
 arm.disabled=laser()||!verified||!position||!!running||preparing
 if(arm.disabled)arm.checked=false
 const locked=busy||!arm.checked||!verified||preparing
 for(const button of directions)button.disabled=holding!==button&&locked
 for(const id of ['usbHome','usbGo'])$(id).disabled=locked
 $('usbReturn').disabled=locked||!origin
 $('usbSet').disabled=!verified||busy||preparing
 $('usbRun').disabled=locked||!review||done>0
 $('usbPrepare').disabled=busy||preparing||!verified
 for(const id of ['usbMode','usbX','usbY','usbFeed','usbStep','usbKind','usbStart'])$(id).disabled=!!running||preparing||!!holding
 anchor.disabled=!!running||preparing||startMode.value==='bed'
 $('usbOrigin').textContent=origin?'Session XY '+origin.join(', '):'Session only'
 $('usbProgress').value=review?progressPercent(done,review.points.length)/100:0
 paint()
}
let lastPaint=-Infinity
function paint(){
 if(running==='engrave'&&done<review?.points.length&&performance.now()-lastPaint<65)return
 lastPaint=performance.now()
 const c=$('usbMap'),g=c.getContext('2d')
 g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,c.width,c.height)
 g.setTransform(1.52,0,0,-1.52,16,648)
 g.lineWidth=1;g.strokeStyle='#324a43'
 for(let i=0;i<=400;i+=50){g.beginPath();g.moveTo(i,0);g.lineTo(i,415);g.moveTo(0,i);g.lineTo(400,i);g.stroke()}
 g.strokeStyle='#79988b';g.strokeRect(0,0,400,415)
 if(review){
  let a=review.start
  for(const [i,p] of review.points.entries()){
   g.strokeStyle=i<done?'#62e3ab':review.travel[i]?'#a1aeb5':'#69bbff'
   g.setLineDash(review.travel[i]?[4,4]:[])
   g.beginPath();g.moveTo(...a);g.lineTo(...p);g.stroke();a=p
  }
  g.setLineDash([])
 }
 if(origin){g.strokeStyle='#ff9ab6';g.strokeRect(origin[0]-4,origin[1]-4,8,8)}
 if(position){
  const [x,y]=position
  g.strokeStyle='#ffce60';g.lineWidth=2;g.beginPath();g.arc(x,y,5,0,7);g.moveTo(x-9,y);g.lineTo(x+9,y);g.moveTo(x,y-9);g.lineTo(x,y+9);g.stroke()
 }
}
function showTiming({quality:q,job}){
 const continuous=job.delivery==='contour'
 $('laserQuality').hidden=false
 $('laserStats').textContent=q.segments.length+' segments · '+(continuous?0:q.stops.length)+' planned stops inside strokes'
 $('laserTiming').textContent=q.marked.toFixed(1)+' mm marked · '+q.short+' under 10 ms · shortest '+q.minimum.toFixed(2)+' ms. '+(continuous?'Continuous transfer can still run out of queued moves.':'Each circle requires a full stop.')
 const canvas=$('laserDetail'),ctx=canvas.getContext('2d')
 const coords=q.segments.flatMap(s=>[s.a,s.b])
 const [x,y]=[0,1].map(k=>coords.map(p=>p[k]))
 const l=Math.min(...x),b=Math.min(...y),w=Math.max(...x)-l,h=Math.max(...y)-b
 const scale=Math.min((canvas.width-36)/w,(canvas.height-36)/h)
 const project=([x,y])=>[canvas.width/2+(x-l-w/2)*scale,canvas.height/2-(y-b-h/2)*scale]
 ctx.clearRect(0,0,canvas.width,canvas.height)
 ctx.lineWidth=3;ctx.lineCap='round'
 for(const {a,b,ms} of q.segments){
  ctx.strokeStyle=ms<10?'#ffbf57':'#74bcff'
  ctx.beginPath();ctx.moveTo(...project(a));ctx.lineTo(...project(b));ctx.stroke()
 }
 ctx.strokeStyle='#ff91ad';ctx.lineWidth=2
 for(const p of q.stops){ctx.beginPath();ctx.arc(...project(p),5,0,2*Math.PI);ctx.stroke()}
}
$('laserDelivery').onchange=()=>{invalidate();message('Transfer changed. Review again.');render()}
function invalidate(){
 $('laserQuality').hidden=true
 $('laserFlow').textContent=''
 disarm();revision++;review=null;done=0;arm.checked=false
 $('usbSummary').textContent='No route prepared'
}
let logTimer
function flushLog(){
 logTimer=null
 $('usbLog').textContent=log.join('\n')
 $('usbLog').scrollTop=$('usbLog').scrollHeight
}
function note(line){
 log.push(line)
 if(log.length>140)log.shift()
 if(running==='engrave')logTimer??=setTimeout(flushLog,100)
 else{clearTimeout(logTimer);flushLog()}
}
let pollWait=null,inspectOnIdle=false
function poll(){
 if(!connected||busy||preparing||!dialog.open||pollWait)return
 let resolve
 const promise=new Promise(r=>resolve=r)
 pollWait={resolve,promise}
 api.usb('status',ports.value).catch(()=>stop())
}
function reset(reason){
 evidence.interrupt()
 pollWait?.resolve(false);pollWait=null;inspectOnIdle=false
 clearTimeout(timer)
 pauseWanted=false;resumeIndex=null
 connected=busy=verified=preparing=false
 holding=running=origin=position=null;invalidate()
 $('usbProfile').textContent=''
 reportStatus()
 $('usbState').textContent='Disconnected'
 $('usbPosition').textContent='—'
 message(reason);render()
}
async function request(action,data){
 clearTimeout(timer)
 busy=true
 if(action==='connect'){inspectOnIdle=true;invalidate();connected=true;reportStatus();log=[];note('Connecting to '+ports.value);$('usbState').textContent='Connecting…'}
 if(action!=='status'){arm.checked=false;message(data?.mode==='home'?'Homing requested. Use the physical stop if needed.':'Waiting for controller…')}
 render()
 try{await api.usb(action,data??ports.value)}
 catch(e){await api.usb('stop').catch(()=>{});reset(e.message)}
}
api.onUSB(line=>{
 evidence.observe(line)
 if(line.startsWith('READY ')||line.startsWith('NOTE Engraving complete.'))reportStatus()
 if(line.startsWith('CLOSED ')){
  const warning=abortPending||running==='engrave'?'Check output at machine. Use hardware stop if needed. ':''
  abortPending=false
  reset(warning+(line.slice(7)||'Port closed.'));return
 }
 if(!connected)return
 if(line.startsWith('REVIEWED ')){
  if(laser()&&review?.job){
   checkedJob=Number(line.split(' ')[1])
   message('Preflight passed. Check placement and settings. Review expires in 60 seconds.')
  }
  return
 }
 if(line.startsWith('BLOCKED ')){disarm();message(line.slice(8));note(line);render();return}
 if(line.startsWith('DISARM ')){invalidate();message(line.slice(7));render();return}
 if(line.startsWith('FLOW ')&&running==='engrave'){
  const [,refills,gaps,bursts,lines,bytes,stops,ms]=line.split(' ').map(Number)
  $('laserFlow').textContent=refills+' moving refills · '+gaps+' mid-stroke Idle samples · '+(ms/1000).toFixed(1)+' s'
  $('laserFlow').title=lines+' moves in '+bursts+' bursts · peak '+bytes+' bytes · '+stops+' verified stops'
  note(line);return
 }
 if(queued()){
  const [type,index,total,lines,bytes]=line.split(' ')
  if(type==='STREAM'){
   const info='Jog '+index+' of '+total+' accepted · '+lines+' pending'
   note(info)
   if(!pauseWanted)message(info)
   return
  }
  if(type==='BUFFER'){
   note('Group '+index+' / '+total+' · '+lines+' accepted · '+bytes+' bytes')
   if(!pauseWanted)message('Group '+index+' of '+total+' accepted. Checking position…')
   return
  }
  if(type==='CHECKPOINT'){
   if(running==='engrave'&&!pauseWanted)message('Live engraving · group '+index+' · stay at the machine')
   if(!dialog.open||(running!=='engrave'&&!document.hasFocus())){stop();return}
   api.usb(pauseWanted?'pause':'next',Number(index)).catch(()=>stop())
   return
  }
  if(type==='PAUSED'){
   resumeIndex=Number(index)
   message('Paused at a verified stop. Resume within two minutes or disconnect.')
   render();return
  }
 }
 if(line.startsWith('PROFILE')){
  const profile=line.slice(8)
  if(profile.replace('A:S exception','A:S · isolated motion only')!==$('usbProfile').textContent){arm.checked=false;holding=null}
  $('usbProfile').textContent=profile.replace('A:S exception','A:S · isolated motion only')
  return
 }
 if(line.startsWith('PROGRESS ')&&review){
  done=Number(line.split(' ')[1])
  const returning=review.mode!=='dry'&&done===review.points.length-1
  $('usbSummary').textContent=done+' / '+review.points.length+' targets · '+progressPercent(done,review.points.length)+'%'+(returning?' · Returning to start':'')
  $('usbProgress').value=progressPercent(done,review.points.length)/100
  paint();return
 }
 if(line.startsWith('READY ')){
  pauseWanted=false;resumeIndex=null
  pollWait?.resolve(true);pollWait=null
  const previous=running
  running=null;busy=false;verified=line==='READY true'
  if(inspectOnIdle&&$('usbState').textContent==='Idle'){inspectOnIdle=false;request('inspect');return}
  if(!verified){holding=null;if(previous!=='engrave'&&!(review?.job&&done))invalidate()}
  if($('usbInfo').textContent==='Waiting for controller…')message(verified?'Checks passed. Verify the reference and clearance.':'Inspect while Idle to check motion eligibility.')
  if(holding&&previous==='hold'&&verified&&dialog.open&&document.hasFocus()){
   step(holding);return
  }
  holding=null;render()
  if(dialog.open)timer=setTimeout(poll,$('usbInfo').textContent.includes('Waiting for an Ov')?200:1000)
  return
 }
 if(line.startsWith('NOTE '))message(line.slice(5))
 if(line.startsWith('RX <')){
  const fields=line.slice(4,-1).split('|')
  $('usbState').textContent=fields.shift()
  $('usbPosition').textContent=fields.filter(f=>/^(MPos|WPos|FS):/.test(f)).join('  ·  ')
  if(laser()){
   const fs=fields.find(f=>f.startsWith('FS:'))?.slice(3).split(',')
   if(fs?.length===2)$('usbPosition').textContent+=' · '+fs[0]+' mm/min · S '+fs[1]+' (reported)'
  }
  const xy=fields.find(f=>f.startsWith('MPos:'))?.slice(5).split(',').slice(0,2).map(Number)
  position=inside(xy)?xy:null
  // The USB worker checks each report against the inspected build, power
  // profile and job. BLOCKED and DISARM invalidate the review in both processes.
  if(laser()&&!running){
   const accessories=fields.filter(f=>f.startsWith('A:'))
   if(accessories.length>1||accessories.some(f=>f!=='A:'&&f!=='A:S')){
    disarm();message('Engraving locked. Unexpected accessory report.')
   }
  }
  if(!running&&review&&String(review.start)!==String(position)&&done===0)invalidate()
  paint()
 }
 note(line)
})
async function refresh(){
 busy=true;render()
 try{
  const names=await api.usb('list')
  ports.replaceChildren(new Option('Choose port',''),...names.map(n=>new Option(n,n)))
  reset(names.length?'Select the Falcon port. Opening a port may restart its controller.':'No COM ports found.')
 }catch(e){reset(e.message)}
}
function speed(){
 const f=feed.valueAsNumber
 if(!Number.isInteger(f)||f<60||f>3000)throw Error('Choose a whole speed from 60 to 3000 mm/min.')
 return f
}
function attempt(fn){
 try{fn()}catch(e){holding=null;arm.checked=false;message(e.message);render()}
}
function move(mode,points){
 if(laser()||!verified||busy||!position||(!arm.checked&&!holding))return
 const f=speed()
 if(!points.every(inside))throw Error('Move exceeds the Falcon bed.')
 if(!['frame','trace','dry','buffered','stream'].includes(mode))invalidate()
 if(mode==='home')origin=null
 running=mode
 request('motion',{mode,start:position,points,feed:f,isolated:true})
}
function step(button){
 attempt(()=>{
  const p=[...position],axis=button.dataset.step[0]==='X'?0:1
  const d=holding?speed()/300:Number($('usbStep').value)
  p[axis]=Math.round(1000*(p[axis]+Number(button.dataset.step.slice(1))*d))/1000
  move(holding?'hold':'step',[p])
 })
}
let holdLimit
function release(){
 if(!holding)return
 clearTimeout(holdLimit);holding=null;arm.checked=false;render()
}
for(const button of directions){
 button.onclick=()=>{if($('usbStep').value!=='hold'&&arm.checked)step(button)}
 button.onpointerdown=e=>{
  if(e.button!==0||!e.isPrimary||$('usbStep').value!=='hold'||!arm.checked||busy||pollWait)return
  e.preventDefault();button.setPointerCapture(e.pointerId);holding=button;clearTimeout(holdLimit);holdLimit=setTimeout(release,5000);step(button)
 }
 button.onlostpointercapture=button.onpointercancel=button.onpointerup=release
}
$('usbSet').onclick=()=>{origin=[...position];invalidate();render()}
$('usbReturn').onclick=()=>attempt(()=>move('goto',[origin]))
$('usbGo').onclick=()=>attempt(()=>{
 const absolute=$('usbMode').value==='absolute'
 const target=['usbX','usbY'].map((id,i)=>$(id).value===''?position[i]:$(id).valueAsNumber+(absolute?0:position[i]))
 if(String(target)===String(position))throw Error('Enter a different target.')
 move('goto',[target])
})
$('usbHome').onclick=()=>attempt(()=>{
 if(confirm('Home both axes using the controller homing cycle? Only the hardware stop can interrupt homing. This clears the session origin.'))move('home',[])
 else{arm.checked=false;render()}
})
for(const id of ['usbMode','usbX','usbY','usbFeed','usbStep','usbKind','usbStart','usbAnchor','usbDelivery'])$(id).oninput=()=>{invalidate();render()}
$('usbPrepare').onclick=async()=>{
 invalidate();preparing=true;render()
 const token=revision,mode=$('usbKind').value,start=[...position]
 try{
  speed()
  const ref=startMode.value==='bed'?null:startMode.value==='current'?start:origin
  if(startMode.value==='origin'&&!origin)throw Error('Set a session origin first.')
  const detail={mode}
  window.dispatchEvent(new CustomEvent('usb-artwork',{detail}))
  if(detail.error)throw Error(detail.error)
  if(mode==='dry'){
   detail.layout.placement={mode:ref?'relative':'bed',anchor:anchor.value,x:ref?.[0]??0,y:ref?.[1]??0}
   const plan=await api.study('preview',detail.layout)
   if(!plan.rehearsalAllowed)throw Error(plan.diagnostics.find(d=>d.level==='error')?.message||'Resolve the preview errors first.')
   detail.paths=plan.paths
  }
  if(token!==revision||!verified||String(position)!==String(start))return
  review=route(mode,detail.paths,start,mode==='dry'?null:ref,anchor.value)
  $('usbSummary').textContent=review.points.length+' targets · '+review.length.toFixed(1)+' mm · '+(mode==='dry'?'Ends at final point':'Returns to start')
  message(delivery.value==='stream'?'Continuous test. Up to 3 jogs can finish after Pause. Check the route and clearance.':delivery.value==='buffered'?'Buffered jog test. Pause waits for a verified stop. Review the route before Run.':'Review the route and travel. Check clearance, then confirm and Run.')
 }catch(e){if(token===revision)message(e.message)}
 finally{preparing=false;render();if(connected&&!busy){clearTimeout(timer);timer=setTimeout(poll,1000)}}
}
$('usbRun').onclick=()=>attempt(()=>{if(review&&!done)move(delivery.value==='steps'?review.mode:delivery.value,review.points)})
task.onchange=()=>{invalidate();message(laser()?'Live output selected. Review the job after inspection.':'Motion only. Power isolation required.');render()}
$('laserReview').onclick=async()=>{
 if(!laser()||busy||preparing||(connected&&(!verified||!position)))return
 clearTimeout(timer);invalidate();preparing=true;render()
 const token=revision,start=connected?[...position]:[0,0]
 try{
  const detail={mode:'dry'}
  window.dispatchEvent(new CustomEvent('usb-artwork',{detail}))
  if(detail.error)throw Error(detail.error)
  if(detail.layout.placement?.mode!=='bed')throw Error('Select absolute bed placement in the study first.')
  const plan=await api.study('preview',detail.layout)
  if(token!==revision||(connected&&!verified)||!dialog.open||!laser())return
  if(detail.layout.layers.some(l=>l.include&&!l.visible))throw Error('Show or exclude hidden layers before engraving.')
  review=engravingReview(plan,start,$('laserDelivery').value)
  reviewedPlan=plan.id
  showTiming(review)
  $('usbSummary').textContent=review.points.length+' targets · '+review.length.toFixed(1)+' mm including return'
  if(!connected){message('Offline preview from XY 0,0. Connect and inspect before a live review.');return}
  await request('review',review.job)
 }catch(e){invalidate();message(e.message)}
 finally{preparing=false;render();if(connected&&!busy){clearTimeout(timer);timer=setTimeout(poll,1000)}}
}
$('laserArm').onclick=async()=>{
 if(!laser()||!checkedJob||busy||preparing||!verified||!review?.job)return
 clearTimeout(timer);arming=preparing=true;render()
 const id=checkedJob
 try{
  const ok=await api.usb('arm',id)
  armed=!!ok&&id===checkedJob&&connected&&dialog.open
  message(armed?'ARMED · Start engraving will fire the laser.':'Not armed.')
 }catch(e){disarm();message(e.message)}
 finally{arming=preparing=false;render();if(connected)timer=setTimeout(poll,500)}
}
$('laserStart').onclick=()=>{
 if(!laser()||!armed||!checkedJob||busy||preparing||!verified||!review?.job||!dialog.open||!document.hasFocus())return
 const id=checkedJob
 evidence.start(reviewedPlan,review.job.delivery,$('usbProfile').textContent)
 $('evidenceStatus').textContent='Disconnect before saving. No artwork, port, coordinates or camera frames.'
 reportStatus()
 disarm();running='engrave';request('engrave',id)
 message('Live job · verifying controller before motion')
}
$('usbOpen').onclick=()=>{if(!dialog.open){task.value='dry';dialog.showModal();if(!connected)refresh()}}
$('usbRefresh').onclick=refresh
ports.onchange=arm.onchange=render
$('usbConnect').onclick=()=>request('connect')
$('usbInspect').onclick=()=>{invalidate();request('inspect')}
function stop(){
 clearTimeout(timer)
 if(connected){abortPending=running==='engrave';api.usb('stop').catch(e=>reset(e.message));reset(running==='engrave'?'Abort requested. Verify shutdown at the machine.':'Closing port…')}
}
pauseButton.onclick=()=>{
 if(!queued())return
 if(resumeIndex===null){
  pauseWanted=true
  message('Waiting for queued motion to stop…')
 }else{
  if(!document.hasFocus())return
  const index=resumeIndex
  pauseWanted=false;resumeIndex=null
  message('Checking firmware, laser state and position before resuming…')
  api.usb('resume',index).catch(()=>stop())
 }
 render()
}
$('usbStop').onclick=stop
$('usbDone').onclick=()=>dialog.close()
dialog.onclose=stop
window.addEventListener('blur',()=>{
 release()
 arm.checked=false
 if(!arming&&laser()&&!running&&checkedJob){disarm();message('Focus lost. Review again.')}
 if(running&&running!=='home'&&running!=='engrave')stop()
 render()
})
// Keep controls steady during background reads. Recheck eligibility before
// dispatching any click that overlapped the serial request.
for(const button of [...directions,...['usbInspect','usbSet','usbReturn','usbGo','usbHome','usbPrepare','usbRun','laserReview','laserArm','laserStart'].map($)]){
 const click=button.onclick
 button.onclick=async function(...args){
  const pending=pollWait,token=revision
  if(pending&&(!await pending.promise||token!==revision||!connected||!dialog.open||!document.hasFocus()||busy||preparing||button.disabled||button.closest('[hidden]')))return
  return click.apply(this,args)
 }
}
render()

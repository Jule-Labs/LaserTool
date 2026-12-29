const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const {listPorts}=require('./connections.cjs')

module.exports=function registerUSB(ipcMain,window,page,binary,powerMonitor){
 let review=null,armed=null,confirming=false
 let checkpoint=null,engraving=false
 let worker,ready=false,verified=false,opening=false
 const web=window.webContents
 const emit=line=>{if(!web.isDestroyed())web.send('usb-line',line)}
 function stop(){
  opening=false
  engraving=false;checkpoint=review=armed=null
  ready=verified=false
  if(worker&&!worker.stdin.writableEnded)worker.stdin.end('stop\n')
 }
 window.on('close',stop)
 window.on('blur',()=>{if(!confirming)armed=null})
 for(const name of ['render-process-gone','did-start-navigation','unresponsive'])web.on(name,stop)
 powerMonitor.on('suspend',stop)
 powerMonitor.on('lock-screen',stop)
 ipcMain.handle('usb',async(event,action,name)=>{
  if(event.senderFrame!==web.mainFrame||event.senderFrame.url!==page)throw Error('Untrusted sender')
  if(process.platform!=='win32')throw Error('Live USB requires the Windows build.')
  if(action==='list')return (await listPorts()).map(p=>p.path)
  if(action==='stop'){stop();return}
  if(action==='connect'){
   if(worker||opening)throw Error('Connection already open or closing.')
   opening=true
   try{
    const ports=await listPorts()
    if(!opening||!ports.some(p=>p.path===name))throw Error('Port unavailable.')
    const child=spawn(binary,['--usb-grbl',name],{windowsHide:true})
    worker=child
    let reason=''
    child.stdin.on('error',stop)
    child.on('error',e=>{reason=e.message})
    child.stderr.on('data',data=>{reason=String(data).trim()})
    createInterface({input:child.stdout}).on('line',line=>{
     if(worker!==child||child.stdin.writableEnded)return
     const gate=/^(CHECKPOINT|PAUSED) ([1-9]\d{0,4})$/.exec(line)
     if(gate)checkpoint={kind:gate[1],index:Number(gate[2])}
     if(line.startsWith('REVIEWED ')){
      const [,id,power,feed,groups]=line.split(' ').map(Number)
      review={id,power,feed,groups,continuous:line.split(' ')[5]==='contour'}
     }
     if(line.startsWith('BLOCKED ')||line.startsWith('DISARM ')||line==='READY false')review=armed=null
     if(line.startsWith('READY ')){engraving=false;ready=true;verified=line==='READY true'}
     emit(line)
    })
    child.on('close',()=>{
     if(worker!==child)return
     worker=null;engraving=false;checkpoint=review=armed=null
     ready=verified=false
     emit('CLOSED '+reason)
    })
   }finally{opening=false}
   return
  }
  // Only an already authorized engraving can advance in the background.
  // Never infer that permission from a renderer-supplied mode or job id.
  if(checkpoint&&worker&&verified&&name===checkpoint.index&&
     (checkpoint.kind==='CHECKPOINT'?['pause','next'].includes(action):action==='resume')){
   if(!window.isFocused()&&(!engraving||action==='resume')){
    stop()
    throw Error('Focus LaserTool before resuming or moving.')
   }
   checkpoint=null
   worker.stdin.write(action+' '+name+'\n')
   return
  }
  if(['motion','review','arm','engrave'].includes(action)&&!window.isFocused()){
   stop()
   throw Error('Focus LaserTool before starting USB commands.')
  }
  if(!worker||!ready||confirming)throw Error('USB worker unavailable.')
  if(action==='arm'){
   if(!verified||!review||review.id!==name)throw Error('Review the job again.')
   const candidate=review
   armed=null;confirming=true
   try{
    const {response}=await require('electron').dialog.showMessageBox(window,{
     type:'warning',title:'Arm Falcon engraving',message:'Arm real laser output?',
     detail:candidate.power+'% · '+candidate.feed+' mm/min · '+(candidate.continuous?'Continuous contours, up to 10 mm queued':candidate.groups+' verified groups')+'. A:S is fixed on this firmware and cannot verify laser output. Confirm the machine is homed, the reviewed path is clear, protective equipment and extraction are in use, and you are at the hardware stop. Start will fire the laser. Switching windows will not stop the job.',
     buttons:['Cancel','Arm laser'],defaultId:0,cancelId:0,noLink:true
    })
    if(response!==1||candidate!==review||!worker||!verified)return false
    armed=candidate
    return true
   }finally{confirming=false}
  }
  let message
  if(action==='engrave'){
   if(!verified||!armed||armed!==review||armed.id!==name)throw Error('Arm a reviewed job first.')
   message='engrave '+armed.id
   engraving=true
   armed=review=null
  }else if(action==='review'&&verified&&name?.points?.length<=10000){
   armed=review=null
   message='review '+JSON.stringify(name)
   if(message.length>1000000)throw Error('Review too large')
  }else if(action==='inspect'||action==='status')message=action
  else if(action==='motion'&&verified&&name?.isolated===true&&Array.isArray(name.points)&&name.points.length<=50000){
   message=JSON.stringify(name)
   if(message.length>2500000)throw Error('Route too large')
  }else throw Error('USB action unavailable.')
  if(action!=='status')armed=review=null
  ready=false
  worker.stdin.write(message+'\n')
 })
}

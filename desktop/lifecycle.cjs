// Main-process ownership: renderer timers cannot keep a run alive by themselves.
function createLifecycle({lab,powerSaveBlocker,notify=()=>{},clock=()=>performance.now(),heartbeatTimeout=8000}){
 let blocker=null,lastHeartbeat=clock(),lastTick=clock(),lastEvent='',closed=false;
 const active=()=>lab.active();
 function sync(){
  if(active()&&blocker===null){try{blocker=powerSaveBlocker.start('prevent-app-suspension');}catch(e){interrupt('Could not inhibit host sleep: '+e.message);}}
  else if(!active()&&blocker!==null){try{powerSaveBlocker.stop(blocker);}finally{blocker=null;}}
 }
 function snapshot(){return {sleepInhibited:blocker!==null&&powerSaveBlocker.isStarted(blocker),active:active(),lastEvent,heartbeatAgeMs:Math.max(0,Math.round(clock()-lastHeartbeat)),hardwareEnabled:false};}
 function interrupt(reason){if(closed)return;lastEvent=reason;if(lab.peek().state!=='Disconnected')lab.interrupt(reason);sync();notify(snapshot());}
 return {
  update(){sync();},heartbeat(){lastHeartbeat=clock();},snapshot,
  event(kind){const reasons={suspend:'Host suspended',resume:'Host resumed; previous session cannot be trusted',shutdown:'Host shutdown requested',renderer:'Workspace renderer exited or reloaded',unresponsive:'Workspace renderer is unresponsive',window:'Workspace closed'};if(!reasons[kind])throw new Error('Unknown host event');interrupt(reasons[kind]);},
  tick(){const now=clock(),gap=now-lastTick;lastTick=now;if(active()&&(now-lastHeartbeat>heartbeatTimeout||gap>heartbeatTimeout))interrupt(gap>heartbeatTimeout?'Host scheduling gap exceeded session watchdog':'Workspace heartbeat expired');},
  close(){if(closed)return;interrupt('Application is closing');closed=true;if(blocker!==null){powerSaveBlocker.stop(blocker);blocker=null;}}
 };
}
module.exports={createLifecycle};

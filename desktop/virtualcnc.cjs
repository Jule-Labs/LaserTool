const {spawn}=require('node:child_process');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const net=require('node:net');
const {createLab}=require('./lab.cjs');
const delay=ms=>new Promise(r=>setTimeout(r,ms));

// Launch only a private instance; never attach to a shared machine or enumerate
// hardware ports. Its PTY is also independently restricted by the Go worker.
async function startVirtualCNC(binary,onFailure,onSnapshot,{signal}={}){
 signal?.throwIfAborted();
 if(!['darwin','linux'].includes(process.platform))throw new Error('VirtualCNC PTYs currently require macOS/Linux. Windows keeps the in-memory lab; physical COM ports are disabled.');
 const root=process.env.LASERTOOL_VIRTUALCNC_ROOT||path.join(os.homedir(),'Projects/Jule Labs/VirtualCNC');
 const executable=path.join(root,'build/bin/vcnc-sim'),profile=path.join(root,'profiles/falcon2/machine.conf');
 await fs.access(executable);await fs.access(profile);
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'lasertool-vcnc-'));
 const port=path.join(dir,'tty'),socket=path.join(dir,'control.sock');
 let stateRevision=0;
 let heartbeat,worker,control,state,buffer='',closed=false,exited=false,log='';
 const child=spawn(executable,[profile,'--port',port,'--control',socket,'--eeprom',path.join(dir,'eeprom.bin'),'--start','10,10,0'],{cwd:dir,stdio:['ignore','pipe','pipe']});
 const collect=data=>{log=(log+data.toString()).slice(-8000);};child.stdout.on('data',collect);child.stderr.on('data',collect);
 child.on('error',e=>{exited=true;log+=e.message;});child.on('exit',()=>{exited=true;if(!closed&&worker)onFailure('Private VirtualCNC exited; no replay.');});
 function close(){if(closed)return;closed=true;clearInterval(heartbeat);worker?.close();control?.destroy();if(!exited)child.kill('SIGTERM');child.once('exit',()=>fs.rm(dir,{recursive:true,force:true}).catch(()=>{}));if(exited)fs.rm(dir,{recursive:true,force:true}).catch(()=>{});}
 signal?.addEventListener('abort',close,{once:true});
 const check=()=>{signal?.throwIfAborted();if(closed)throw new Error('Private simulator connection was closed');};
 try{
  check();const deadline=Date.now()+15000;
  while(Date.now()<deadline&&!control){check();if(exited)throw new Error('VirtualCNC could not start: '+log);try{await fs.access(socket);control=net.createConnection(socket);await new Promise((r,j)=>{control.once('connect',r);control.once('error',j);});}catch{control?.destroy();control=null;await delay(50);}}
  if(!control)throw new Error('VirtualCNC control socket did not appear');
  control.on('error',e=>{if(!closed){close();onFailure('VirtualCNC control channel failed: '+e.message);}});
  control.on('data',data=>{buffer+=data.toString();if(buffer.length>1024*1024){close();onFailure('VirtualCNC control stream exceeded limit');return;}let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);try{const v=JSON.parse(line);if(['state','get'].includes(v.type)&&Array.isArray(v.pos)&&v.pos.length===3&&v.pos.every(Number.isFinite)){state={...v,receivedAt:Date.now()};stateRevision++;}}catch{close();onFailure('Invalid VirtualCNC control stream');}}});
  control.write('get\n');
  while(Date.now()<deadline&&(!state||state.t<2)){check();if(exited)throw new Error('VirtualCNC exited: '+log);await delay(50);control.write('get\n');}
  if(!state||state.t<2)throw new Error('VirtualCNC firmware did not boot');
  heartbeat=setInterval(()=>{if(!closed&&!control.destroyed)control.write('get\n');},500);heartbeat.unref();
  worker=createLab(binary,onFailure,onSnapshot,['--virtualcnc-pty',port]);
  await worker.request('connect');
  let snapshot;
  while(Date.now()<deadline){check();await delay(100);snapshot=await worker.request('snapshot');if(snapshot.state==='Connected / unready')break;if(snapshot.state==='Interrupted / state unknown')throw new Error(snapshot.reason);}
  if(snapshot?.state!=='Connected / unready')throw new Error('VirtualCNC handshake timed out');
  check();const getState=()=>{if(!state||Date.now()-state.receivedAt>1500)throw new Error('Fresh simulator machine state required');return structuredClone(state);};
  const freshState=async()=>{check();const revision=stateRevision;control.write('get\n');const end=Date.now()+1500;while(stateRevision===revision&&Date.now()<end){check();await delay(5);}if(stateRevision===revision)throw new Error('Fresh private simulator position request timed out');return getState();};
  return {portPath:port,freshState,request:async(action,payload)=>{const value=await worker.request(action,payload);return {...value,machine:getState(),transport:'VirtualCNC PTY'};},getState,close};
 }catch(e){close();throw e;}
}
const ACTIVE=new Set(['Running','Pausing','Paused','Finishing','Jogging (virtual)']);
const empty=()=>({state:'Disconnected',jobId:'',session:0,run:0,total:0,sent:0,acknowledged:0,outstandingBytes:0,capacity:127,hardwareEnabled:false,referenceVerified:false,reason:'Connect a simulator; physical access remains disabled.',log:[]});
function createRunRouter(binary,onFailure=()=>{},onSnapshot=()=>{},options={}){
 const memoryFactory=options.memoryFactory||createLab,externalFactory=options.externalFactory||startVirtualCNC;
 let memory,external,loading=false,prepared=null,epoch=0,closed=false,latched=false,latest=empty(),controller;
 const contexts=new Map();
 const publish=s=>{latest={...s,hardwareEnabled:false,referenceVerified:false};const context=contexts.get(s.jobId);if(context)latest.context=structuredClone(context);onSnapshot(latest);return structuredClone(latest);};
 function callbacks(token){return [message=>{if(token===epoch&&!closed){router.interrupt(message);onFailure(message);}},snapshot=>{if(token===epoch&&!closed&&!latched){if(snapshot.state==='Interrupted / state unknown'){latest=snapshot;router.interrupt(snapshot.reason);onFailure(snapshot.reason);}else publish(snapshot);}}];}
 function release(){controller?.abort();controller=null;external?.close();memory?.close();external=memory=null;prepared=null;}
 function freshMemory(){epoch++;release();latched=false;latest=empty();memory=memoryFactory(binary,...callbacks(epoch));}
 const router={
  peek:()=>structuredClone(latest),
  active:()=>ACTIVE.has(latest.state),
  describePlan(context){if(!context||typeof context.planId!=='string')throw new Error('Plan context required');contexts.set(context.planId,structuredClone(context));if(contexts.size>30)contexts.delete(contexts.keys().next().value);},
  interrupt(reason){
   if(closed||latched)return structuredClone(latest);
   epoch++;latched=true;loading=false;release();
   return publish({...latest,rehearsal:undefined,state:'Interrupted / state unknown',outstandingBytes:0,commandedOffAcknowledged:false,referenceVerified:false,reason:String(reason).slice(0,1000)+' Reconnect explicitly and load a fresh plan; nothing will replay.',log:[...(latest.log||[]),String(reason).slice(0,240)].slice(-120)});
  },
  async request(action,payload){
   if(closed)throw new Error('Run router closed');
   if(action==='snapshot'&&latched)return structuredClone(latest);
   if(loading)throw new Error('Wait for the simulator to finish connecting');
   if(['connect','virtualcnc-connect'].includes(action)){
    if(router.active())throw new Error('Abort the active run or jog first');
    if(action==='connect')freshMemory();
    else{
     epoch++;release();latched=false;loading=true;latest={...empty(),state:'Connecting to VirtualCNC'};controller=new AbortController();const token=epoch;
     try{const worker=await externalFactory(binary,...callbacks(token),{signal:controller.signal});if(token!==epoch){worker.close();throw new Error('Simulator connection was interrupted');}external=worker;return publish(await external.request('snapshot'));}
     catch(e){if(token===epoch){router.interrupt(e.message);onFailure(e.message);}throw e;}
     finally{if(token===epoch)loading=false;}
    }
   }
   if(latched){if(action==='disconnect')return publish({...empty(),reason:latest.reason});throw new Error('Session interrupted; reconnect and load a new plan.');}
   if(!memory&&!external)freshMemory();
   const token=epoch;
   if(action==='jog'){if(external){const state=await external.freshState();if(token!==epoch)throw new Error('Session changed before jog');if(state.overtravel||state.state!=='Idle')throw new Error('Fresh private simulator Idle and in-bounds physical position required');payload={jog:{...payload.jog,limitOrigin:state.pos.slice(0,2)}};}}
   if(external&&action==='start'){
    const now=external.getState();if(!prepared||now.pos.some((n,i)=>Math.abs(n-prepared[i])>0.001))throw new Error('Simulator position changed; rebuild/load the preview before starting');
   }
   const result=await(external||memory).request(action,payload);
   if(token!==epoch||latched)throw new Error('Session changed during this request; stale response discarded.');
   if(action==='jog'&&result.state==='Jogging (virtual)')prepared=null;
   if(external&&action==='load')prepared=external.getState().pos;
   return publish(result);
  },
  checkPlan(plan){
   if(latched)throw new Error('Reconnect the interrupted simulator before loading a plan.');
   if(!external)return;
   if(plan.placement.mode!=='relative')throw new Error('VirtualCNC requires Current position placement. Absolute machine-reference qualification is deferred.');
   const machine=external.getState(),dx=machine.pos[0]-plan.placement.x,dy=machine.pos[1]-plan.placement.y,b=plan.bounds;
   if(machine.overtravel||b[0]+dx<0||b[1]+dy<0||b[2]+dx>400||b[3]+dy>415)throw new Error('Plan would leave the simulator’s physical travel at its current head position. Restart the private simulator or change anchor/layout.');
  },
  close(){if(closed)return;closed=true;epoch++;release();}
 };
 freshMemory();return router;
}
module.exports={startVirtualCNC,createRunRouter};

const test=require('node:test');const assert=require('node:assert/strict');
const {createRunRouter}=require('../desktop/virtualcnc.cjs');const {createLifecycle}=require('../desktop/lifecycle.cjs');
function fixture(){
 const workers=[];let now=0;const snapshots=[],failures=[];
 function factory(_binary,fail,publish){const state={state:'Disconnected',jobId:'',session:1,run:0,total:3,acknowledged:0,log:[]};const worker={fail,publish,state,closed:false,request:async(action,payload)=>{if(action==='connect'){state.state='Connected / unready';state.jobId='';}if(action==='load'){state.jobId=payload.jobId;state.state='Prepared (virtual)';}if(action==='start')state.state='Running';publish({...state});return {...state};},close(){this.closed=true;}};workers.push(worker);return worker;}
 const lab=createRunRouter('unused',m=>failures.push(m),s=>snapshots.push(s),{memoryFactory:factory});let token=0;const blockers=new Set();
 const guard=createLifecycle({lab,clock:()=>now,powerSaveBlocker:{start:type=>{assert.equal(type,'prevent-app-suspension');blockers.add(++token);return token;},stop:id=>blockers.delete(id),isStarted:id=>blockers.has(id)}});
 const start=async()=>{await lab.request('connect');await lab.request('load',{jobId:'job',code:'fixture'});await lab.request('start');guard.heartbeat();guard.update();};
 return {lab,guard,workers,snapshots,failures,blockers,start,advance:ms=>{now+=ms;}};
}
test('sleep interruption closes ownership, discards late results and requires explicit reconnect',async()=>{
 const f=fixture();try{await f.start();assert.equal(f.guard.snapshot().sleepInhibited,true);const old=f.workers.at(-1);f.guard.event('suspend');assert.ok(old.closed);assert.equal(f.guard.snapshot().sleepInhibited,false);assert.equal(f.lab.peek().jobId,'job');assert.match(f.lab.peek().reason,/Host suspended/);old.publish({...old.state,state:'Complete (virtual)'});assert.equal((await f.lab.request('snapshot')).state,'Interrupted / state unknown');await assert.rejects(f.lab.request('resume'),/reconnect/);await assert.rejects(f.lab.request('start'),/reconnect/);f.guard.event('resume');await f.lab.request('connect');assert.equal(f.lab.peek().jobId,'');assert.equal(f.lab.peek().state,'Connected / unready');}finally{f.guard.close();f.lab.close();}
});
test('heartbeat and host scheduling gaps interrupt independently of renderer polling',async()=>{
 for(const mode of ['heartbeat','gap']){const f=fixture();try{await f.start();if(mode==='heartbeat'){for(let i=0;i<9;i++){f.advance(1000);f.guard.tick();}}else{f.advance(9000);f.guard.heartbeat();f.guard.tick();}assert.match(f.lab.peek().reason,mode==='gap'?/scheduling gap/:/heartbeat expired/);assert.equal(f.blockers.size,0);}finally{f.guard.close();f.lab.close();}}
});
test('worker failure preserves interruption evidence and a newly connected worker is empty',async()=>{
 const f=fixture();try{await f.start();const worker=f.workers.at(-1);worker.fail('worker died');worker.fail('duplicate exit');assert.equal(f.failures.length,1);assert.equal(f.lab.peek().state,'Interrupted / state unknown');assert.equal(f.lab.peek().jobId,'job');await f.lab.request('connect');assert.equal(f.lab.peek().jobId,'');assert.notEqual(f.workers.at(-1),worker);}finally{f.guard.close();f.lab.close();}
});
test('in-flight startup cannot install a simulator after shutdown',async()=>{
 let resolve,signal;let closed=false;
 const memoryFactory=()=>({request:async()=>({state:'Disconnected',log:[]}),close(){}});
 const lab=createRunRouter('unused',()=>{},()=>{},{memoryFactory,externalFactory:(_b,_f,_s,opts)=>{signal=opts.signal;return new Promise(r=>{resolve=r;});}});
 try{const connecting=lab.request('virtualcnc-connect');lab.interrupt('shutdown');assert.ok(signal.aborted);resolve({close(){closed=true;},request:async()=>({state:'Connected / unready',log:[]})});await assert.rejects(connecting,/interrupted/);assert.ok(closed);assert.equal(lab.peek().state,'Interrupted / state unknown');}finally{lab.close();}
});
test('a real worker exit can be recovered without restarting the app or replaying a job',async()=>{
 const path=require('node:path'),{createLab}=require('../desktop/lab.cjs');let pid;let failed;const failure=new Promise(r=>{failed=r;});const binary=path.join(process.cwd(),'build',`${process.platform}-${process.arch}`,'lasertool-core'+(process.platform==='win32'?'.exe':''));
 const lab=createRunRouter(binary,failed,()=>{},{memoryFactory:(...args)=>{const worker=createLab(...args);pid=worker.pid;return worker;}});
 try{await lab.request('connect');await lab.request('load',{jobId:'worker-exit-fixture',code:'M5 S0\nG1 X1 F1000\nM5 S0\n'});await lab.request('start');process.kill(pid);await Promise.race([failure,new Promise((_,j)=>setTimeout(()=>j(new Error('Worker-exit notification timed out')),4000).unref())]);assert.equal(lab.peek().state,'Interrupted / state unknown');assert.equal(lab.peek().jobId,'worker-exit-fixture');await lab.request('connect');assert.equal(lab.peek().jobId,'');assert.equal(lab.peek().state,'Connected / unready');}finally{lab.close();}
});

const {spawn}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {createInterface}=require('node:readline');
function createLab(binary,onFailure,onSnapshot=()=>{},args=['--job-lab']){
 const workerSession=randomUUID();const child=spawn(binary,args,{stdio:['pipe','pipe','pipe'],windowsHide:true});const pending=new Map();let sequence=0,failure,closed=false;
 function fail(message){if(closed||failure)return;failure=message;for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error(message));}pending.clear();onFailure(message);}
 child.on('error',()=>fail('Virtual run worker could not start'));child.on('exit',()=>fail('Virtual run worker stopped; state unknown'));child.stdin.on('error',()=>fail('Virtual run worker connection failed'));child.stderr.on('data',data=>console.error(String(data)));
 createInterface({input:child.stdout}).on('line',line=>{if(line.length>256*1024){fail('Oversized virtual run response');child.kill();return;}try{const value=JSON.parse(line),entry=pending.get(value.id);if(!entry)return;clearTimeout(entry.timer);pending.delete(value.id);if(value.snapshot){value.snapshot.workerSession=workerSession;onSnapshot(value.snapshot);}value.error?entry.reject(new Error(value.error)):entry.resolve(value.snapshot);}catch{fail('Invalid virtual run response');child.kill();}});
 function request(action,payload={}){if(closed||failure)return Promise.reject(new Error(failure||'Virtual run worker closed')); if(pending.size>=8)return Promise.reject(new Error('Virtual run request queue is full'));return new Promise((resolve,reject)=>{const id=++sequence,timer=setTimeout(()=>{fail('Virtual run worker timed out');child.kill();},3000);pending.set(id,{resolve,reject,timer});child.stdin.write(JSON.stringify({...payload,id,action})+'\n');});}
 return {request,pid:child.pid,close:()=>{if(closed)return;closed=true;for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error('Virtual run worker closed'));}pending.clear();child.stdin.end();setTimeout(()=>{if(child.exitCode===null)child.kill();},500).unref();}};
}
module.exports={createLab};

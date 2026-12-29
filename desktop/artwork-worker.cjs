const {execFile}=require('node:child_process');
const LIMIT=24*1024*1024;
function createArtworkWorker(binary){
 const tasks=new Set();let preview=null;
 function request(mode,value){
  if(!['--gray16','--preview','--audit-linear','--import-artwork','--export-gcode','--export-arcs','--frame-lab'].includes(mode))throw new Error('Unsupported artwork worker mode');
  const text=JSON.stringify(value);if(Buffer.byteLength(text)>LIMIT)throw new Error('Request exceeds size limit');
  return new Promise((resolve,reject)=>{
   const task={cancelled:false,process:null};tasks.add(task);if(mode==='--preview')preview=task;
   task.process=execFile(binary,[mode],{timeout:20000,maxBuffer:64*1024*1024,windowsHide:true},(error,stdout,stderr)=>{
    tasks.delete(task);if(preview===task)preview=null;
    if(task.cancelled)return reject(new Error('Preview cancelled. Project unchanged.'));
    if(error)return reject(new Error(stderr.trim().slice(0,8000)||'Artwork worker exceeded its resource budget'));
    try{resolve(JSON.parse(stdout));}catch{reject(new Error('Invalid artwork worker response'));}
   });task.process.stdin.on('error',()=>{});task.process.stdin.end(text);
  });
 }
 return {request,cancelPreview(){if(!preview)return false;preview.cancelled=true;preview.process.kill();return true;},close(){for(const task of tasks){task.cancelled=true;task.process.kill();}}};
}
module.exports={createArtworkWorker};

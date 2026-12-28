const model=import('./ui/project.mjs');
const text=(v,n)=>typeof v==='string'&&v.length<=n;
const time=v=>v===null||typeof v==='string'&&Number.isFinite(Date.parse(v));
async function validateRuns(value){
 if(!value||value.version!==1||!Array.isArray(value.runs)||value.runs.length>50)throw new Error('Invalid virtual run history');
 const {validateProject,newLayer}=await model;
 return value.runs.map(r=>{
  if(!r||!text(r.runId,80)||!r.runId||!text(r.planId,200)||!r.planId||!text(r.state,80)||!time(r.startedAt)||!time(r.endedAt)||r.hardwareEnabled!==false||!['total','acknowledged'].every(k=>Number.isInteger(r[k])&&r[k]>=0&&r[k]<=500000)||r.acknowledged>r.total||!text(r.reason,2000)||!Array.isArray(r.log)||r.log.length>120||r.log.some(v=>!text(v,1000)))throw new Error('Invalid virtual run history entry');
  if(r.context!==undefined&&r.context!==null){const c=r.context;if(!text(c.studyName,512)||!text(c.sourceHash,64)||!/^[a-f0-9]{64}$/.test(c.sourceHash)||!['job','frame'].includes(c.mode)||c.planId!==r.planId||!Array.isArray(c.layers)||c.layers.length>64||Buffer.byteLength(JSON.stringify(c))>64*1024)throw new Error('Invalid stored run context');validateProject({version:5,layers:c.layers.map((l,i)=>({...newLayer(l.name,i,l.id),operation:l.operation})),groups:[],placement:c.placement,stock:c.stock},{paths:[]});}
  return structuredClone(r);
 });
}
module.exports={validateRuns};

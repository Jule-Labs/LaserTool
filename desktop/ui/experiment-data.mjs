const id=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(s);
const text=(s,n)=>typeof s==='string'&&s.length<=n;
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const thickness=n=>n===null||Number.isFinite(n)&&n>0&&n<=100;
export function validateExperiment(e,operation){
 if(!e||e.version!==1||!['grid','slots'].includes(e.kind)||!text(e.title,80)||!e.title.trim()||!text(e.material,80)||!thickness(e.thickness)||!thickness(e.measuredThickness)||!date(e.createdOn)||!Array.isArray(e.samples)||e.samples.length<1||e.samples.length>49)throw new Error('Invalid material-test record.');
 const ids=new Set();return {version:1,kind:e.kind,title:e.title,material:e.material,thickness:e.thickness,measuredThickness:e.measuredThickness,createdOn:e.createdOn,samples:e.samples.map(s=>{
  if(!s||!id(s.id)||ids.has(s.id)||!id(s.groupId)||!id(s.layerId)||!text(s.label,80)||!s.label||!text(s.description,1000))throw new Error('Invalid material-test sample.');ids.add(s.id);
  let result=null;if(s.result!==null){const r=s.result;if(!r||!date(r.date)||!text(r.notes,2000)||!r.notes.trim()||!thickness(r.measuredThickness))throw new Error('Enter a real observation date and notes.');if(!Array.isArray(r.geometry)||r.geometry.length>10000)throw new Error('Invalid observed geometry.');let count=0;const geometry=r.geometry.map(line=>{if(!Array.isArray(line))throw new Error('Invalid observed geometry.');return line.map(p=>{if(++count>10000||!p||![p.x,p.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e7))throw new Error('Observed geometry exceeds its limit.');return {x:p.x,y:p.y};});});
 const op=operation(r.operation);if(op.kind==='unassigned'||op.speed===null||op.power===null)throw new Error('An observation requires complete operation settings.');
 result={geometry,date:r.date,notes:r.notes,measuredThickness:r.measuredThickness,operation:op};}
  return {id:s.id,groupId:s.groupId,layerId:s.layerId,label:s.label,description:s.description,result};
 })};
}

import { newLayer, validateProject, validatePreset } from './project.mjs';
const id=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(s);
const name=s=>typeof s==='string'&&s.trim().length>0&&s.length<=80;
const text=(s,n)=>typeof s==='string'&&s.length<=n;
export function validDate(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;}
const thickness=n=>n===null||Number.isFinite(n)&&n>0&&n<=100;
export function validateOperation(operation){return validateProject({version:5,layers:[{...newLayer('Validation',0,'validation'),operation}],groups:[]},{paths:[]}).layers[0].operation;}
export function validateMaterialLibrary(value){
 if(!value||value.version!==1||!Array.isArray(value.materials)||value.materials.length>100)throw new Error('Invalid material library (maximum 100 materials).');
 const materials=new Set(),operations=new Set();
 return {version:1,materials:value.materials.map(m=>{
  if(!m||!id(m.id)||materials.has(m.id)||!name(m.name)||!thickness(m.thickness)||!thickness(m.measuredThickness)||!Array.isArray(m.operations))throw new Error('Enter a material name, valid thickness.');
  materials.add(m.id);const names=new Set();
  const entries=m.operations.map(p=>{
   if(!p||!id(p.id)||operations.has(p.id)||!name(p.name)||names.has(p.name.trim().toLowerCase())||p.machineId!=='falcon2-40w-study'||!text(p.notes,2000)||typeof p.tested!=='boolean'||!(p.testedOn===null||validDate(p.testedOn))||p.tested&&!p.testedOn)throw new Error('Use a unique operation name for this material and a valid tested date.');
   operations.add(p.id);names.add(p.name.trim().toLowerCase());if(operations.size>500)throw new Error('Material library is limited to 500 operations.');
   return {id:p.id,name:p.name.trim(),machineId:p.machineId,notes:p.notes,tested:p.tested,testedOn:p.testedOn,operation:validateOperation(p.operation)};
  });
  return {id:m.id,name:m.name.trim(),thickness:m.thickness,measuredThickness:m.measuredThickness,operations:entries};
 })};
}
export function migratePresets(presets){
 const materials=[];const keys=new Map();
 for(const raw of presets){
  const p=validatePreset(raw),key=JSON.stringify([p.material,p.thickness,p.measuredThickness]);
  let m=keys.get(key);if(!m){m={id:'legacy-material-'+materials.length,name:p.material,thickness:p.thickness,measuredThickness:p.measuredThickness,operations:[]};materials.push(m);keys.set(key,m);}
  let opName=p.name,i=2;while(m.operations.some(o=>o.name.toLowerCase()===opName.toLowerCase()))opName=p.name.slice(0,72)+' ('+(i++)+')';
  m.operations.push({id:p.id,name:opName,machineId:p.machineId,notes:p.notes,tested:p.tested,testedOn:p.testedOn,operation:p.operation});
 }
 return validateMaterialLibrary({version:1,materials});
}
export function changeMaterialLibrary(library,action,payload){
 const next=validateMaterialLibrary(library);
 if(action==='save-material'){
  const i=next.materials.findIndex(m=>m.id===payload.id),m={...payload,operations:i<0?[]:next.materials[i].operations};
  if(i<0)next.materials.push(m);else next.materials[i]=m;
 }else{
  const m=next.materials.find(m=>m.id===payload.materialId);if(!m)throw new Error('Material no longer exists.');
  if(action==='delete-material'){if(m.operations.length)throw new Error('Delete this material’s operations first.');next.materials=next.materials.filter(x=>x!==m);}
  else if(action==='save-operation'){const i=m.operations.findIndex(p=>p.id===payload.preset.id);if(i<0)m.operations.push(payload.preset);else m.operations[i]=payload.preset;}
  else if(action==='delete-operation'){if(!m.operations.some(p=>p.id===payload.operationId))throw new Error('Operation no longer exists.');m.operations=m.operations.filter(p=>p.id!==payload.operationId);}
  else throw new Error('Unknown material library action.');
 }
 return validateMaterialLibrary(next);
}
export function materialLabel(m){return m.thickness===null?m.name:`${m.thickness} mm · ${m.name}`;}

const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const LIMIT=24*1024*1024;
class LocalStore{
  constructor(root){this.root=root;this.recoveryId=randomUUID();this.queue=Promise.resolve();this.runQueue=Promise.resolve();this.materialQueue=Promise.resolve();this.profileQueue=Promise.resolve();}
  async flush(){await Promise.all([this.queue,this.runQueue,this.materialQueue,this.profileQueue]);}
  async read(name,limit=LIMIT){const file=path.join(this.root,name);const handle=await fs.open(file,'r');try{const stat=await handle.stat();if(!stat.isFile()||stat.size>limit)throw new Error('Stored data exceeds size limit');const b=Buffer.alloc(limit+1);let offset=0;while(offset<=limit){const {bytesRead}=await handle.read(b,offset,limit+1-offset,null);if(!bytesRead)break;offset+=bytesRead;}if(offset>limit)throw new Error('Stored data exceeds size limit');return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(0,offset)));}finally{await handle.close();}}
  write(name,value,limit=LIMIT){const text=JSON.stringify(value)+'\n';if(Buffer.byteLength(text)>limit)return Promise.reject(new Error('Stored data exceeds size limit'));const run=async()=>{await fs.mkdir(this.root,{recursive:true});const target=path.join(this.root,name),temp=path.join(this.root,`.${randomUUID()}.tmp`);try{await fs.writeFile(temp,text,{flag:'wx',mode:0o600});await fs.rename(temp,target);}finally{await fs.rm(temp,{force:true}).catch(()=>{});}};this.queue=this.queue.catch(()=>{}).then(run);return this.queue;}
  async recoveries(){await fs.mkdir(this.root,{recursive:true});const files=(await fs.readdir(this.root)).filter(n=>/^recovery-[a-f0-9-]{36}\.ltstudy$/.test(n));if(files.length>100)throw new Error('More than 100 recovery files; archive old recoveries before continuing.');const records=[];for(const name of files){try{const value=await this.read(name);records.push({id:name.slice(9,-8),name:value.recovery?.name||'Recovered study',updatedAt:value.recovery?.updatedAt||'',valid:!!value.layout});}catch{records.push({id:name.slice(9,-8),name:'Unreadable recovery',updatedAt:'',valid:false});}}return records.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));}
  recoveryName(id=this.recoveryId){if(!/^[a-f0-9-]{36}$/.test(id))throw new Error('Invalid recovery identity');return `recovery-${id}.ltstudy`;}
  saveRecovery(study,name){return this.write(this.recoveryName(),{...study,recovery:{name:String(name).slice(0,512),updatedAt:new Date().toISOString()}});}
  async clearRecovery(id=this.recoveryId){await this.queue.catch(()=>{});await fs.rm(path.join(this.root,this.recoveryName(id)),{force:true});}
  restore(id){return this.read(this.recoveryName(id));}
  async runs(){try{const value=await this.read('virtual-runs.json',4*1024*1024);return await require('./run-history.cjs').validateRuns(value);}catch(e){if(e.code==='ENOENT')return [];throw e;}}
  recordRun(record){this.runQueue=this.runQueue.catch(()=>{}).then(async()=>{const runs=(await this.runs()).filter(r=>r.runId!==record.runId);runs.unshift(record);const next=await require('./run-history.cjs').validateRuns({version:1,runs:runs.slice(0,50)});await this.write('virtual-runs.json',{version:1,runs:next},4*1024*1024);});return this.runQueue;}
  async machineProfile(){const {validateProfile,defaults}=require('./machine-profile.cjs');try{return validateProfile(await this.read('machine-profile.json',128*1024));}catch(e){if(e.code==='ENOENT')return defaults();throw e;}}
  changeMachineProfile(action,value){
   const run=async()=>{const {validateProfile}=require('./machine-profile.cjs');const before=await this.machineProfile();let next;
    if(action==='edit'){if(!value||Object.keys(value).some(k=>!['name','notes','preferredPort'].includes(k)))throw new Error('Only machine notes, name and preferred port may be edited.');next={...before,...value};}
    else if(action==='observe'){next={...before,lastSimulatorObservation:value};}
    else throw new Error('Unknown machine profile action');
    next=validateProfile(next);await this.write('machine-profile.json',next,128*1024);return next;
   };this.profileQueue=this.profileQueue.catch(()=>{}).then(run);return this.profileQueue;
  }
  async materialLibrary(){
    const {validateMaterialLibrary,migratePresets}=await import('./ui/materials.mjs');
    try{return validateMaterialLibrary(await this.read('material-library.json',1024*1024));}
    catch(error){if(error.code!=='ENOENT')throw error;return migratePresets(await this.presets());}
  }
  changeMaterials(action,payload){
    const run=async()=>{const {changeMaterialLibrary}=await import('./ui/materials.mjs');const next=changeMaterialLibrary(await this.materialLibrary(),action,payload);await this.write('material-library.json',next,1024*1024);return next;};
    this.materialQueue=this.materialQueue.catch(()=>{}).then(run);return this.materialQueue;
  }
  async presets(){try{const data=await this.read('presets.json',512*1024);if(data.version!==1||!Array.isArray(data.presets)||data.presets.length>100)throw new Error('Invalid preset library');return data.presets;}catch(e){if(e.code==='ENOENT')return [];throw e;}}
  async savePreset(preset){const presets=await this.presets(),i=presets.findIndex(p=>p.id===preset.id);if(i<0)presets.push(preset);else presets[i]=preset;if(presets.length>100)throw new Error('Preset library is limited to 100 entries');await this.write('presets.json',{version:1,presets},512*1024);return presets;}
  async deletePreset(id){const presets=(await this.presets()).filter(p=>p.id!==id);await this.write('presets.json',{version:1,presets},512*1024);return presets;}
}
module.exports={LocalStore};

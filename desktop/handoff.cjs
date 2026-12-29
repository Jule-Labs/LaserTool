// Shared directories use the operating system's file sharing and permissions.
// A digest detects incomplete copies. It does not authenticate the author.
const fs=require('node:fs/promises')
const {constants}=require('node:fs')
const path=require('node:path')
const {randomUUID,createHash}=require('node:crypto')
const studyVersion=require('./study-version.cjs')
const {prepare}=require('./drawing.cjs')
const limit=24*1024*1024
const pattern=/^(\d{13})-([A-Za-z0-9_-]{1,48})-([a-f0-9]{64})\.ltjob$/
const sha=data=>createHash('sha256').update(data).digest('hex')
const validTitle=s=>typeof s==='string'&&s.trim()&&s.length<=80&&!/[\x00-\x1f]/.test(s)
const identity=p=>({id:p.id,name:p.name,kind:p.kind,field:{width:p.field.width,height:p.field.height}})
function key(profile){return JSON.stringify(identity(profile))}
function checkName(file){
 const m=typeof file==='string'&&pattern.exec(file)
 if(!m)throw Error('Choose a job from the workshop inbox.')
 return m
}
async function publish(folder,{title,note,profile,study,planId,version}){
 if(!validTitle(title)||typeof note!=='string'||note.length>500)throw Error('Use a title up to 80 characters and a note up to 500.')
 const created=Date.now()
 const text=JSON.stringify({format:'LaserTool-handoff',schema:1,created,title,note,version,
  machine:identity(profile),planId,nonce:randomUUID(),study})
 if(Buffer.byteLength(text)>limit)throw Error('Workshop package exceeds 24 MiB.')
 const label=title.replace(/[^A-Za-z0-9_-]+/g,'_').slice(0,48)
 const file=created+'-'+label+'-'+sha(text)+'.ltjob'
 const tmp=path.join(folder,'.'+randomUUID()+'.part')
 const handle=await fs.open(tmp,'wx')
 try{
  try{await handle.writeFile(text);await handle.sync()}finally{await handle.close()}
  await fs.rename(tmp,path.join(folder,file))
 }finally{await fs.rm(tmp,{force:true}).catch(()=>{})}
 return file
}
async function list(folder){
 const entries=await fs.readdir(folder,{withFileTypes:true})
 const names=new Set(entries.filter(e=>e.isFile()).map(e=>e.name))
 const jobs=[...names].filter(n=>pattern.test(n)).sort().reverse()
 return {total:jobs.length,jobs:jobs.slice(0,100).map(file=>{
  const [,stamp,label,hash]=checkName(file)
  return {file,created:Number(stamp),label,hash,opened:names.has(hash+'.opened')}
 })}
}
async function receive(folder,file){
 const [,stamp,,hash]=checkName(file)
 const target=path.join(folder,file)
 const info=await fs.lstat(target)
 if(!info.isFile()||info.size>limit)throw Error('Invalid job or file larger than 24 MiB.')
 const handle=await fs.open(target,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0))
 let bytes
 try{
  const actual=await handle.stat()
  if(!actual.isFile()||actual.size!==info.size)throw Error('Job changed during transfer.')
  bytes=Buffer.alloc(info.size+1)
  let n=0
  while(n<bytes.length){
   const {bytesRead}=await handle.read(bytes,n,bytes.length-n,null)
   if(!bytesRead)break
   n+=bytesRead
  }
  bytes=bytes.subarray(0,n)
 }finally{await handle.close()}
 if(sha(bytes)!==hash)throw Error('Incomplete or changed job. Wait for sync or send a new copy.')
 const job=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
 const {study,machine}=job
 if(job.format!=='LaserTool-handoff'||job.schema!==1||job.created!==Number(stamp)||
    !validTitle(job.title)||typeof job.note!=='string'||job.note.length>500||!validTitle(job.version)||
    !validTitle(machine?.name)||!validTitle(machine.id)||!['grbl','json','dat'].includes(machine.kind)||
    ![machine.field?.width,machine.field?.height].every(n=>Number.isFinite(n)&&n>0&&n<=415)||
    study?.format!=='LaserTool-offline-study'||!Number.isInteger(study.version)||study.version<3||study.version>14||
    study.units!=='mm'||!Array.isArray(study.sources)||!study.layout)throw Error('Unsupported workshop package.')
 return job
}
async function acknowledge(folder,file){
 const hash=checkName(file)[3]
 try{await fs.writeFile(path.join(folder,hash+'.opened'),'Opened for review\n',{flag:'wx'})}
 catch(e){if(e.code!=='EEXIST')throw e}
}
function createHandoff({store,choose,compiler,parse,profile,version}){
 const setting='workshop-folder.json'
 let pending
 async function location(){
  try{return (await store.read(setting,32768)).folder}
  catch(e){if(e.code==='ENOENT')return null;throw e}
 }
 async function review(study,doc,p){
  try{
   const {image,variants,...layout}=study.layout
   const raster=(await import('./ui/study-image.mjs')).prepareImage(study.layout,p)
   const result=await compiler.request('--preview',prepare({layout,sources:study.sources,field:p.field},doc))
   const id=raster?createHash('sha256').update(result.id).update(JSON.stringify(image)).digest('hex'):result.id
   return {id:result.rehearsalAllowed?id:null,stats:result.stats,scans:raster?.scans,
    issue:result.diagnostics.find(d=>d.level==='error')?.message}
  }catch(e){return {id:null,issue:e.message}}
 }
 async function run(action,data,active){
  const {validateProject}=await import('./ui/project.mjs')
  if(action==='choose'||action==='forget'){
   const folder=action==='forget'?null:await choose()
   if(folder||action==='forget'){await store.write(setting,{folder},32768);pending=null}
  }
  const folder=await location()
  if(['choose','list','forget'].includes(action)){
   if(!folder)return {folder:null,jobs:[],total:0}
   try{return {folder,...await list(folder)}}catch{return {folder,jobs:[],total:0,error:'Folder unavailable. Mount the share or choose another folder.'}}
  }
  if(!folder)throw Error('Choose a workshop folder first.')
  const p=await profile()
  if(action==='send'){
   if(!active)throw Error('Open a study first.')
   const layout=validateProject(data.layout,active.doc)
   if(!layout.groups.length&&!layout.image)throw Error('Add artwork before sending.')
   const study={format:'LaserTool-offline-study',version:studyVersion(layout),units:'mm',sources:active.sources,layout}
   const plan=await review(study,active.doc,p)
   const file=await publish(folder,{title:data.title,note:data.note,profile:p,study,planId:plan.id,version})
   return {file,plan}
  }
  if(action==='review'){
   pending=null
   const job=await receive(folder,data.file)
   const {study,machine,title,note,planId}=job
   const doc=await parse(study.sources)
   const layout=study.layout=validateProject(study.layout,doc)
   const plan=await review(study,doc,p)
   const machineMatch=key(p)===key(machine)
   const match=!!plan.id&&plan.id===planId&&machineMatch
   const token=randomUUID()
   pending={file:data.file,folder,token,profile:key(p),match}
   return {token,machine,local:identity(p),machineMatch,match,title,note,version:job.version,plan,placement:layout.placement,
    groups:layout.groups.length,layers:layout.layers.map(l=>({name:l.name,include:l.include,operation:l.operation,runs:l.repeat?.count||1})),
    runs:layout.repeat?.count||1,image:!!layout.image?.enabled}
  }
  if(action==='open'){
   if(!pending||pending.folder!==folder||pending.token!==data.token||pending.profile!==key(p))throw Error('Review this job again.')
   const {file,match}=pending
   const {study,title}=await receive(folder,file)
   const doc=await parse(study.sources)
   const layout=validateProject(study.layout,doc)
   if(!match){
    for(const l of layout.layers)l.include=false
    if(layout.image)layout.image.enabled=false
   }
   return {doc,layout,sources:study.sources,name:title,match,folder,file}
  }
  throw Error('Unsupported handoff request.')
 }
 return {run}
}
module.exports={publish,list,receive,acknowledge,createHandoff}

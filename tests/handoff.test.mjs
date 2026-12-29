import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile,readFile,symlink} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {publish,list,receive,acknowledge,createHandoff} from '../desktop/handoff.cjs'
import {newLayer,validateProject} from '../desktop/ui/project.mjs'
import {defaults} from '../desktop/ui/post-model.mjs'
async function fixture(t){
 const folder=await mkdtemp(path.join(tmpdir(),'lt-workshop-'))
 t.after(()=>rm(folder,{recursive:true,force:true}))
 const profile=defaults().profiles[1],doc={paths:[]}
 const layout=validateProject({version:5,layers:[newLayer('A')],groups:[]},doc)
 const study={format:'LaserTool-offline-study',version:8,units:'mm',sources:[],layout}
 return {folder,profile,doc,study,title:'Tést / plaat',note:'Controleer de maat',planId:null,version:'test'}
}
test('Folder snapshots are unique, portable, bounded and independent of receipts',async t=>{
 const data=await fixture(t),{folder}=data
 const a=await publish(folder,data),b=await publish(folder,data)
 assert.notEqual(a,b)
 await writeFile(path.join(folder,'.partial.part'),'incomplete')
 assert.equal((await list(folder)).total,2)
 const job=await receive(folder,a)
 assert.equal(job.title,data.title)
 assert.equal(job.note,data.note)
 await acknowledge(folder,a)
 await acknowledge(folder,a)
 assert.deepEqual((await list(folder)).jobs.filter(j=>j.opened).map(j=>j.file),[a])
 assert.equal((await receive(folder,a)).nonce,job.nonce)
 await assert.rejects(receive(folder,'../'+a))
 await assert.rejects(acknowledge(folder,'../'+a))
 await writeFile(path.join(folder,a),await readFile(path.join(folder,b)))
 await assert.rejects(receive(folder,a),/changed/)
 if(process.platform!=='win32'){
  await rm(path.join(folder,a))
  await symlink(b,path.join(folder,a))
  await assert.rejects(receive(folder,a))
  assert.equal((await list(folder)).total,1)
 }
})
test('Recheck profile and file after review. Draft opens excluded without changing source.',async t=>{
 const data=await fixture(t)
 const file=await publish(data.folder,data)
 let profile=data.profile
 const h=createHandoff({store:{read:async()=>({folder:data.folder})},parse:async()=>data.doc,
  profile:async()=>profile,compiler:{request:async()=>({id:'local',rehearsalAllowed:true,diagnostics:[]})}})
 const review=await h.run('review',{file})
 assert.equal(review.match,false)
 await assert.rejects(h.run('open',{token:'old'}))
 profile={...profile,field:{width:99,height:99}}
 await assert.rejects(h.run('open',review),/again/)
 profile=data.profile
 const opened=await h.run('open',review)
 assert.equal(opened.layout.layers[0].include,false)
 assert.equal((await receive(data.folder,file)).study.layout.layers[0].include,true)
 await writeFile(path.join(data.folder,file),'damaged')
 await assert.rejects(h.run('open',review),/changed/)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtemp,readFile,writeFile,rm,symlink} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {receive} from '../desktop/handoff.cjs'
import {headless} from '../desktop/mcp.mjs'

test('stdio negotiates, filters tools, rejects unknown actions and survives malformed input',()=>{
 const msgs=[['initialize',{protocolVersion:'2025-11-25'}],['notifications/initialized'],['tools/list'],
  ['tools/call',{name:'connect'}],['tools/call',{name:'inspect_study'}],['ping']]
 const input=msgs.map(([method,params],i)=>JSON.stringify({jsonrpc:'2.0',method,params,id:i===1?undefined:i})).join('\n')
 const proc=spawnSync(process.execPath,['desktop/mcp.mjs'],{input:'bad\n'+input+'\n',encoding:'utf8'})
 assert.equal(proc.status,0,proc.stderr)
 const [bad,init,list,rejected,state,ping]=proc.stdout.trim().split('\n').map(s=>JSON.parse(s))
 assert.equal(bad.error.code,-32700)
 assert.equal(init.result.protocolVersion,'2025-11-25')
 assert.ok(!list.result.tools.some(t=>t.name==='export_job'))
 assert.equal(rejected.error.code,-32602)
 assert.equal(state.result.structuredContent.count,0)
 assert.equal(ping.id,5)
})
test('paired kerf, tabs, repeat, planner, audit, export and reopen use the workshop model',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'lt-mcp-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const h=await headless(dir)
 let {revision,layers}=await h.call('inspect_study',{})
 const layer=layers[0].id
 const run=async(name,args)=>{
  const response=await h.call(name,{revision,...args})
  revision=response.revision??revision
  return response
 }
 const rect={kind:'Rectangle',x:10,y:15,width:30,height:30}
 const before=revision
 await assert.rejects(run('draw',{layer,shapes:[rect,{...rect,width:0}]}))
 assert.equal((await h.call('inspect_study',{})).count,0)
 const {ids}=await run('draw',{layer,shapes:[rect]})
 await assert.rejects(run('transform',{revision:before,groups:ids,dx:1}),/changed/)
 await assert.rejects(run('set_repeat',{count:2,seconds:5,air:false,command:'test'}),/Unknown field/)
 await run('set_operation',{layer,include:true,kind:'cut',speed:1200,power:10,kerf:.2,side:'outside',tabs:{width:1,count:2}})
 await run('set_repeat',{count:2,seconds:5,air:false})
 const plan=await h.call('preview_job',{})
 assert.equal(plan.rehearsalAllowed,true)
 assert.deepEqual(plan.reviewBounds.output,[9.9,14.9,40.1,45.1])
 assert.equal(plan.stats.coolingSeconds,5)
 const audit=await h.call('audit_job',{})
 assert.equal(audit.waits,1)
 assert.equal(audit.tabs,4)
 await assert.rejects(run('export_job',{file:'job.nc',planId:'wrong'}))
 await run('export_job',{file:'job.nc',planId:plan.planId})
 assert.match(await readFile(path.join(dir,'job.nc'),'utf8'),/M5 S0/)
 await assert.rejects(run('create_handoff',{title:'Example',planId:'wrong'}))
 const sent=await run('create_handoff',{title:'Example',note:'Test only',planId:plan.planId})
 const job=await receive(dir,sent.file)
 assert.equal(job.planId,plan.planId)
 assert.equal(job.study.layout.repeat.count,2)
 assert.equal(job.note,'Test only')
 await run('save_study',{file:'job.ltstudy'})
 await assert.rejects(run('save_study',{file:'job.ltstudy'}),/exists/)
 await assert.rejects(run('export_job',{file:'../job.svg'}))
 await assert.rejects(run('open_study',{file:'../job.ltstudy'}))
 if(process.platform!=='win32'){
  await symlink('job.ltstudy',path.join(dir,'link.ltstudy'))
  await assert.rejects(run('open_study',{file:'link.ltstudy'}))
 }
 await run('transform',{groups:ids,dx:10,dy:15})
 assert.equal((await h.call('inspect_outline',{group:ids[0]})).points[0].x,20)
 await run('open_study',{file:'job.ltstudy'})
 assert.equal((await h.call('preview_job',{})).planId,plan.planId)
 await run('export_job',{file:'part.svg'})
 const imported=await run('open_study',{file:'part.svg'})
 assert.ok(imported.layers.every(l=>!l.include))
})
test('editable text, curves and packing preserve separate groups',async()=>{
 const h=await headless()
 const state=await h.call('inspect_study',{})
 const layer=state.layers[0].id
 const {revision,ids}=await h.call('draw',{revision:state.revision,layer,shapes:[
  {kind:'Text',text:'Tool',x:2,y:3,height:6},
  {kind:'Path',nodes:[{x:0,y:0,out:{x:4,y:3}},{x:8,y:5}]},
  {kind:'Ellipse',x:30,y:20,width:10,height:20}]})
 await h.call('arrange',{revision,groups:ids,margin:4,gap:2,rotate:true})
 const job=await h.call('inspect_study',{})
 assert.equal(job.count,3)
 assert.ok(job.groups.every(g=>g.bounds.minX>=3.999))
})

test('Preview a recipe without modifying operations, then restore it explicitly',async()=>{
 const h=await headless()
 const {revision,layers}=await h.call('inspect_study',{})
 const layer=layers[0].id
 const shape=await h.call('draw',{revision,layer,shapes:[{kind:'Line',x:10,y:15,length:25}]})
 const op=await h.call('set_operation',{revision:shape.revision,kind:'score',speed:600,power:5,include:true,layer})
 const saved=await h.call('save_variant',{revision:op.revision,name:'Single'})
 const twice=await h.call('set_repeat',{revision:saved.revision,count:2,seconds:10,air:false})
 const full=await h.call('preview_job',{})
 const sample=await h.call('preview_job',{variant:'Single'})
 assert.equal(sample.stats.traversals,1)
 assert.equal(full.stats.traversals,2)
 assert.equal(sample.differences.length,1)
 assert.equal((await h.call('preview_job',{})).planId,full.planId)
 await h.call('apply_variant',{revision:twice.revision,name:'Single'})
 assert.equal((await h.call('preview_job',{})).planId,sample.planId)
})

test('Mixed study placement respects overscan, image audit and plan identity',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'lt-mcp-image-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const {defaults,machineKey}=await import('../desktop/ui/raster.mjs')
 const h=await headless(dir)
 const {revision,layers,machine}=await h.call('inspect_study',{})
 const layer=layers[0].id
 const shape=await h.call('draw',{revision,layer,shapes:[{kind:'Line',x:10,y:15,length:25}]})
 const op=await h.call('set_operation',{revision:shape.revision,kind:'score',speed:600,power:5,include:true,layer})
 await h.call('save_study',{revision:op.revision,file:'test.ltstudy'})
 const file=path.join(dir,'test.ltstudy')
 const study=JSON.parse(await readFile(file,'utf8'))
 study.version=13
 study.layout.image={name:'test',profile:machine.id,binding:machineKey(machine),config:{...defaults,width:2,pitch:1,power:10},
  source:'AAAA',height:2,rows:2,cols:2,cells:Buffer.from([255,0,0,127]).toString('base64'),enabled:false}
 await writeFile(file,JSON.stringify(study))
 const load=await h.call('open_study',{revision:op.revision,file:'test.ltstudy'})
 await assert.rejects(h.call('place_raster',{revision:load.revision,x:0,y:20,enabled:true}),/overscan/)
 const image=await h.call('place_raster',{revision:load.revision,x:10,y:20,enabled:true})
 const plan=await h.call('preview_job',{})
 assert.equal(plan.image.scans,2)
 await h.call('export_job',{revision:image.revision,planId:plan.planId,file:'mixed.nc'})
 assert.match(await readFile(path.join(dir,'mixed.nc'),'utf8'),/Vector operations follow/)
})

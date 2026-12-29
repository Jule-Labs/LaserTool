import {_electron as electron} from 'playwright'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {mkdirSync,existsSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import path from 'node:path'
import {ribbonClick} from './workspace-test-ui.mjs'
const dir=path.resolve('build/mcp-'+randomUUID())
mkdirSync(dir,{recursive:true})
const env={...process.env,LASERTOOL_USER_DATA:dir,LASERTOOL_TEST_HIDDEN:'1'}
const app=await electron.launch({...process.env.LASERTOOL_EXECUTABLE?
 {executablePath:process.env.LASERTOOL_EXECUTABLE,args:[]}:{args:['.']},env})
const p=await app.firstWindow()
p.setDefaultTimeout(6000)
const errors=[]
p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
const children=[]
async function connect(){
 const proc=spawn(process.execPath,['desktop/mcp.mjs','--desktop'],{env,stdio:['pipe','pipe','inherit']})
 children.push(proc)
 const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]()
 let id=0
 async function rpc(method,params){
  proc.stdin.write(JSON.stringify({jsonrpc:'2.0',method,params,id:++id})+'\n')
  const response=JSON.parse((await lines.next()).value)
  assert.equal(response.id,id)
  return response
 }
 await rpc('initialize',{protocolVersion:'2025-11-25'})
 proc.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
 const list=(await rpc('tools/list')).result.tools.map(t=>t.name)
 return {list,call:(name,args={})=>rpc('tools/call',{name,arguments:args})}
}
async function access(mode){
 await p.click('summary[aria-label="Setup"]')
 await p.click('[data-command="mcpOpen"]')
 await p.selectOption('#mcpMode',mode)
 await p.click('#mcpApply')
 await p.waitForSelector('#mcpDialog',{state:'hidden'})
}
const count=()=>p.locator('#objects option').count()
try{
 await p.waitForFunction(()=>!document.getElementById('objects').disabled)
 assert.ok(!existsSync(dir+'/.lasertool-mcp.json'))
 await p.selectOption('#machineChoice','grbl')
 await access('read')
 const reader=await connect()
 assert.ok(!reader.list.includes('draw'))
 assert.equal((await reader.call('draw')).error.code,-32602)
 assert.equal((await reader.call('inspect_study')).result.structuredContent.count,1)
 await access('edit')
 assert.equal((await reader.call('inspect_study')).result.isError,true)
 const writer=await connect()
 assert.ok(writer.list.includes('draw'))
 assert.ok(!writer.list.includes('export_job'))
 const state=(await writer.call('inspect_study')).result.structuredContent
 const args={revision:state.revision,layer:state.layers[0].id,shapes:[{kind:'Ellipse',x:32,y:20,width:6,height:8}]}
 const result=(await writer.call('draw',args)).result
 assert.ok(result.structuredContent,result.content[0].text)
 assert.equal(await count(),2)
 assert.equal((await writer.call('draw',args)).result.isError,true)
 await ribbonClick(p,'#undo')
 assert.equal(await count(),1)
 assert.equal((await writer.call('transform',{revision:result.structuredContent.revision,groups:result.structuredContent.ids,dx:1})).result.isError,true)
 const current=(await writer.call('inspect_study')).result.structuredContent
 const setup=await writer.call('set_operation',{revision:current.revision,layer:current.layers[0].id,kind:'cut',include:true,speed:1200,power:10,kerf:.2})
 assert.ok(setup.result.structuredContent,setup.result.content[0].text)
 const plan=(await writer.call('preview_job')).result
 assert.ok(plan.structuredContent?.rehearsalAllowed,plan.content[0].text)
 const audit=(await writer.call('audit_job')).result
 assert.equal(audit.structuredContent?.planId,plan.structuredContent.planId,audit.content[0].text)
 await ribbonClick(p,'#undo')
 await access('off')
 assert.ok(!existsSync(dir+'/.lasertool-mcp.json'))
 assert.equal((await writer.call('inspect_study')).result.isError,true)
 assert.deepEqual(errors,[])
 console.log('Desktop MCP inspection, access changes, edits, conflict handling, Undo and revocation passed')
}finally{
 for(const child of children)child.kill()
 await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
}

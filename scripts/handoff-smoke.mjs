import {_electron as electron} from 'playwright'
import {headless} from '../desktop/mcp.mjs'
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import path from 'node:path'
import assert from 'node:assert/strict'
const dir=path.resolve('build/handoff-'+randomUUID())
const folder=dir+'/shared'
mkdirSync(folder,{recursive:true})
const errors=[]
async function session(name,fn){
 const home=dir+'/'+name
 mkdirSync(home,{recursive:true})
 const app=await electron.launch({...process.env.LASERTOOL_EXECUTABLE?
  {executablePath:process.env.LASERTOOL_EXECUTABLE,args:[]}:{args:['.']},
  env:{...process.env,LASERTOOL_USER_DATA:home,LASERTOOL_TEST_HIDDEN:'1'}})
 const p=await app.firstWindow()
 p.setDefaultTimeout(7500)
 p.on('pageerror',e=>{errors.push(e.message);console.log(e.stack)})
 try{
  await app.evaluate(({dialog},folder)=>{
   dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]})
   dialog.showSaveDialog=async()=>({canceled:false,filePath:folder+'/local.ltstudy'})
  },folder)
  await p.waitForFunction(()=>!document.querySelector('#objects').disabled)
  await fn(p,app)
 }finally{
  if(await p.isVisible('#handoffDialog'))console.log(await p.innerText('#hoStatus'),await p.innerText('#hoCheck'))
  await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
 }
}
async function inbox(p,choose=true){
 await p.click('summary[aria-label="File"]')
 await p.click('[data-command="workshopInbox"]')
 if(choose)await p.click('#hoChoose')
 await p.waitForFunction(()=>document.querySelector('#hoSend').disabled===false)
}
await session('sender',async p=>{
 await p.selectOption('#machineChoice','grbl')
 await p.click('#openOperationDialog')
 await p.fill('#operationSpeed','1200')
 await p.fill('#operationPower','10')
 await p.click('#confirmOperation')
 await inbox(p)
 await p.fill('#hoName','Fixture 30')
 await p.fill('#hoNote','Upper left · test only')
 await p.click('#hoSend')
 await p.waitForFunction(()=>document.querySelector('#hoJobs').options.length===1)
 assert.match(await p.innerText('#hoStatus'),/Sent to folder/)
 assert.match(await p.innerText('.project'),/•/)
 await p.click('#hoClose')
})
await session('receiver',async(p,app)=>{
 await inbox(p)
 await p.click('#hoReview')
 await p.waitForSelector('#hoOpen')
 assert.match(await p.innerText('#hoCheck'),/profile differs/)
 await p.click('#hoOpen')
 await p.waitForSelector('#handoffDialog',{state:'hidden'})
 await p.evaluate(()=>document.querySelector('#saveStudy').click())
 await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('local.ltstudy'))
 const study=JSON.parse(readFileSync(folder+'/local.ltstudy'))
 assert.equal(study.layout.layers[0].include,false)
 assert.equal(study.layout.layers[0].operation.speed,1200)
 await p.selectOption('#machineChoice','grbl')
 await inbox(p,false)
 assert.match(await p.locator('#hoJobs option').first().textContent(),/Opened/)
 await p.click('#hoReview')
 await p.waitForSelector('#hoOpen')
 assert.match(await p.innerText('#hoCheck'),/plan ID match/)
 assert.equal(await p.innerText('#hoMessage'),'Upper left · test only')
 await p.screenshot({path:'build/workshop-inbox.png'})
 const file=folder+'/'+readdirSync(folder).find(n=>n.endsWith('.ltjob'))
 const original=readFileSync(file)
 writeFileSync(file,original.subarray(0,40))
 await p.click('#hoOpen')
 await p.waitForFunction(()=>document.querySelector('#hoStatus').textContent.includes('changed job'))
 writeFileSync(file,original)
 await p.click('#hoReview')
 await p.click('#hoOpen')
 await p.waitForSelector('#handoffDialog',{state:'hidden'})
 assert.match(await p.innerText('.project'),/Fixture 30.*•/)
 await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:0})})
 await inbox(p,false)
 await p.click('#hoReview')
 await p.click('#hoOpen')
 await p.waitForFunction(()=>document.querySelector('#hoStatus').textContent.includes('Current study kept'))
 await p.click('#hoClose')
 assert.match(await p.innerText('.project'),/Fixture 30.*•/)
 await p.click('#previewTab')
 await p.click('#buildPreview')
 await p.waitForFunction(()=>!document.querySelector('#exportGcode').disabled)
 assert.match(await p.innerText('#previewSummary'),/1 included layers/)
})
await session('sender',async p=>{
 await inbox(p,false)
 assert.match(await p.locator('#hoJobs option').first().textContent(),/Opened/)
 await p.click('#hoForget')
 await p.waitForFunction(()=>document.querySelector('#hoFolder').textContent.includes('No folder'))
 await p.click('#hoClose')
})
const h=await headless(folder)
const state=await h.call('inspect_study',{})
const loaded=await h.call('open_study',{file:'local.ltstudy',revision:state.revision})
const op=await h.call('set_operation',{revision:loaded.revision,layer:loaded.layers[0].id,kind:'cut',speed:1200,power:10,include:true})
const plan=await h.call('preview_job',{})
const sent=await h.call('create_handoff',{revision:op.revision,planId:plan.planId,title:'MCP fixture'})
await session('receiver',async p=>{
 await inbox(p,false)
 await p.selectOption('#hoJobs',sent.file)
 await p.click('#hoReview')
 await p.waitForSelector('#hoOpen')
 assert.match(await p.innerText('#hoCheck'),/plan ID match/)
 assert.equal(await p.innerText('#hoLabel'),'MCP fixture')
 await p.click('#hoClose')
})
assert.deepEqual(errors,[])
console.log('Shared workshop handoff, machine mismatch, pickup receipt, damage rejection and local rebuild passed')

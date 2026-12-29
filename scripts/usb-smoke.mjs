import {_electron as electron} from 'playwright'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync} from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
const dir=path.resolve('build/usb-'+randomUUID())
mkdirSync(dir)
const app=await electron.launch({args:['.'],env:{...process.env,LASERTOOL_USER_DATA:dir,LASERTOOL_TEST_HIDDEN:'1'}})
const p=await app.firstWindow()
p.setDefaultTimeout(5000)
p.on('pageerror',console.error)
try{
 await p.waitForFunction(()=>!document.getElementById('objects').disabled)
 await app.evaluate(({ipcMain})=>{
  ipcMain.removeHandler('usb')
  global.moves=[]
  let pos=[120,130]
  ipcMain.handle('usb',(e,action,data)=>{
   if(action==='inspect')global.inspected=true
   if(action==='list')return ['COM5']
   const emit=s=>e.sender.send('usb-line',s)
   if(action==='stop'){emit('CLOSED ');return}
   if(action==='review'){
    global.job=data
    emit(global.verifiedProfile?'REVIEWED 1 10 2400 7':'BLOCKED Engraving locked. Controller reports A:S.')
   }
   if(action==='arm')return data===1
   if(action==='engrave'){
    global.burn=data
    emit('FLOW 10 2 15 46 106 3 5650')
    global.checkpoint=()=>emit('CHECKPOINT 2')
    return
   }
   if(action==='next'&&global.burn){
    global.advanced=data
    emit('PROGRESS '+global.job.points.length+' '+global.job.points.length)
   }
   if(action==='pause'){emit('PAUSED '+data);return}
   if(action==='resume'){global.resumed=data;emit('PROGRESS 6 6')}
   if(action==='motion'){
    global.moves.push(data)
    if(['buffered','stream'].includes(data.mode)){
     emit(data.mode==='stream'?'STREAM 1 2 1':'BUFFER 1 2 1 38')
     setTimeout(()=>emit('CHECKPOINT 1'),500)
     return
    }
    pos=data.points.at(-1)||[0.025,0.025]
    emit('PROGRESS '+data.points.length+' '+data.points.length)
   }
   setTimeout(()=>{
    emit('RX <Idle|MPos:'+pos.join(',')+',0.000|FS:0,0|Ov:100,100,100'+'|A:S>')
    emit(global.verifiedProfile?'PROFILE CV50 20231129-1110 · A:S fixed by firmware · No optical feedback':'PROFILE CV50 V3.0.5 · A:S exception · M5 and S0 confirmed')
    emit('READY true')
   },action==='motion'?150:10)
  })
 })
 const moves=()=>app.evaluate(()=>global.moves)
 await p.selectOption('#machineChoice','grbl')
 await p.waitForTimeout(500)
 await p.evaluate(()=>document.getElementById('usbOpen').click())
 await p.selectOption('#usbPorts','COM5')
 await p.click('#usbConnect')
 await p.waitForFunction(()=>!document.querySelector('#usbSet').disabled)
 assert.equal(await app.evaluate(()=>global.inspected),true)
 await p.click('#usbSet')
 await p.selectOption('#usbStep','100')
 await p.check('#usbArm')
 await p.click('[data-step=X1]')
 await p.waitForTimeout(300)
 assert.deepEqual((await moves())[0].points,[[220,130]])
 await p.selectOption('#usbMode','relative')
 await p.fill('#usbX','-100')
 await p.check('#usbArm')
 await p.click('#usbGo')
 await p.waitForTimeout(300)
 assert.deepEqual((await moves())[1].points,[[120,130]])
 await p.selectOption('#usbStart','origin')
 await p.selectOption('#usbAnchor','center')
 await p.click('#usbPrepare')
 console.log(await p.innerText('#usbInfo'),await p.innerText('#usbSummary'))
 await p.check('#usbArm')
 await p.screenshot({path:'build/usb-test.png'})
 await p.click('#usbRun')
 await p.waitForTimeout(300)
 assert.equal((await moves())[2].points.length,6)
 assert.deepEqual((await moves())[2].points.at(-1),[120,130])
 await p.selectOption('#usbStep','hold')
 await p.check('#usbArm')
 const box=await p.locator('[data-step=Y1]').boundingBox()
 await p.mouse.move(box.x+8,box.y+8);await p.mouse.down();await p.waitForTimeout(450);await p.mouse.up()
 const count=(await moves()).length
 await p.waitForTimeout(450)
 assert.equal((await moves()).length,count)
 assert.ok(count>=4)
 await p.selectOption('#usbStart','bed')
 await p.selectOption('#usbKind','trace')
 await p.click('#usbPrepare')
 await p.check('#usbArm')
 await p.click('#usbRun')
 await p.waitForTimeout(300)
 assert.equal((await moves()).at(-1).mode,'trace')
 await p.evaluate(()=>window.addEventListener('usb-artwork',e=>{
   for(const l of e.detail.layout.layers) Object.assign(l.operation,{kind:'score',speed:600,power:0,passes:2})
 },{once:true}))
 await p.selectOption('#usbKind','dry')
 await p.click('#usbPrepare')
 await p.waitForTimeout(500)
 console.log(await p.innerText('#usbInfo'),await p.innerText('#usbSummary'))
 await p.check('#usbArm')
 await p.click('#usbRun')
 await p.waitForTimeout(300)
 const dry=(await moves()).at(-1)
 assert.equal(dry.mode,'dry')
 assert.ok(dry.points.length>=10)
 assert.deepEqual(Object.keys(dry).sort(),['feed','isolated','mode','points','start'])
 await p.selectOption('#usbKind','frame')
 assert.equal(await p.inputValue('#usbDelivery'),'steps')
 for(const mode of ['buffered','stream']){
 await p.selectOption('#usbDelivery',mode)
 await p.waitForFunction(()=>document.querySelector('#usbSummary').textContent==='No route prepared')
 await p.click('#usbPrepare')
 await p.check('#usbArm')
 await p.click('#usbRun')
 await p.click('#usbPause')
 await p.waitForFunction(()=>document.querySelector('#usbPause').textContent==='Resume')
 await p.click('#usbPause')
 assert.equal(await app.evaluate(()=>global.resumed),1)
 assert.equal((await moves()).at(-1).mode,mode)
 await p.waitForFunction(()=>!document.querySelector('#usbDelivery').disabled)
 }
 await p.selectOption('#usbTask','laser')
 assert.ok(await p.isDisabled('#laserStart'))
 assert.ok(await p.isHidden('#usbRun'))
 await p.evaluate(()=>window.addEventListener('usb-artwork',e=>{
   const layout=structuredClone(e.detail.layout)
   layout.placement={mode:'bed',anchor:'bottom-left',x:0,y:0}
   for(const l of layout.layers) Object.assign(l.operation,{kind:'score',speed:2400,power:10,passes:1,airAssist:false})
   e.detail.layout=layout
 }))
 await p.click('#laserReview')
 await p.waitForTimeout(350)
 console.log(await p.innerText('#usbInfo'),await p.innerText('#laserPlan'))
 assert.ok(await p.isDisabled('#laserStart'))
 assert.ok(await p.isDisabled('#laserArm'))
 assert.match(await p.innerText('#usbInfo'),/A:S/)
 assert.equal(await p.innerText('#usbState'),'Idle')
 assert.ok(await p.isEnabled('#laserReview'))
 assert.match(await p.innerText('#usbSummary'),/targets/)
 assert.equal(await app.evaluate(()=>global.job.delivery),'contour')
 assert.match(await p.innerText('#laserStats'),/0 planned stops/)
 await app.evaluate(()=>{global.verifiedProfile=true})
 await p.selectOption('#laserDelivery','')
 await p.click('#laserReview')
 await p.waitForFunction(()=>!document.querySelector('#laserArm').disabled)
 assert.equal(await app.evaluate(()=>global.job.delivery),undefined)
 await p.selectOption('#laserDelivery','contour')
 assert.ok(await p.isDisabled('#laserArm'))
 await p.click('#laserReview')
 await p.waitForTimeout(1250)
 assert.match(await p.innerText('#usbProfile'),/A:S fixed/)
 await p.click('#laserArm')
 await p.waitForTimeout(1200)
 assert.ok(await p.isEnabled('#laserStart'))
 await p.screenshot({path:'build/power23.png'})
 await p.click('#laserStart')
 await p.evaluate(()=>{
  Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>false})
  window.dispatchEvent(new Event('blur'))
 })
 assert.ok(await p.isDisabled('#laserDelivery'))
 await app.evaluate(()=>global.checkpoint())
 await p.waitForTimeout(250)
 assert.equal(await app.evaluate(()=>global.advanced),2)
 assert.match(await p.innerText('#laserFlow'),/2 mid-stroke Idle/)
 assert.ok(await p.isEnabled('#laserDelivery'))
 assert.equal(await p.innerText('#usbState'),'Idle')
 await p.evaluate(()=>{delete document.hasFocus})
 assert.equal(await app.evaluate(()=>global.burn),1)
 assert.ok(await p.isDisabled('#laserStart'))
 await p.click('#usbStop')
 await app.evaluate(({dialog},f)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:f})},dir+'/evidence.json')
 await p.click('#lastEngraving summary')
 await p.click('#saveEvidence')
 await p.waitForFunction(()=>document.querySelector('#evidenceStatus').textContent.includes('saved locally'))
 const report=JSON.parse(readFileSync(dir+'/evidence.json'))
 assert.equal(report.outcome,'unconfirmed')
 assert.equal(report.flow.midStrokeIdle,2)
 assert.equal(report.flow.peakBytes,106)
 assert.doesNotMatch(JSON.stringify(report),/COM5|MPos|M4 S|points/)
 console.log('Motion UI passed',count)
}finally{
 await p.screenshot({path:'build/usb-final.png'}).catch(()=>{})
 await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
}

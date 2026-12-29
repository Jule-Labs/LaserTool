import {_electron as electron} from 'playwright'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync} from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
const dir=path.resolve('build/camera-'+randomUUID())
mkdirSync(dir,{recursive:true})
const app=await electron.launch({args:['--use-fake-device-for-media-stream','.'],env:{...process.env,LASERTOOL_USER_DATA:dir,LASERTOOL_TEST_HIDDEN:'1'}})
const p=await app.firstWindow()
p.setDefaultTimeout(7500)
p.on('pageerror',console.error)
try{
 await p.waitForFunction(()=>!document.getElementById('objects').disabled)
 await p.selectOption('#machineChoice','grbl')
 await p.evaluate(()=>document.getElementById('usbOpen').click())
 await p.click('#bedCamera')
 assert.equal(await p.innerText('#cameraBadge'),'Off')
 await p.click('#cameraToggle')
 await p.waitForFunction(()=>document.querySelector('#cameraBadge').dataset.live==='true')
 await p.click('#calibration summary')
 console.log(await p.innerText('#calibrationResult'))
 for(const ext of ['pdf','svg']){
  const target=path.join(dir,'target.'+ext)
  await app.evaluate(({dialog},filePath)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath})},target)
  await p.click('#camera'+ext.toUpperCase())
  await p.waitForFunction(()=>document.querySelector('#calibrationResult').textContent.startsWith('Target saved'))
  assert.ok(readFileSync(target,'utf8').startsWith(ext==='pdf'?'%PDF':'<svg'))
  await p.evaluate(()=>{document.querySelector('#calibrationResult').textContent=''})
 }
 await p.evaluate(async()=>{
  const {black,centre}=await import('./bed-markers.mjs')
  const original=CanvasRenderingContext2D.prototype.drawImage
  CanvasRenderingContext2D.prototype.drawImage=function(src,...args){
   if(src.id!=='bedVideo')return original.call(this,src,...args)
   this.fillStyle='#777'
   this.fillRect(0,0,this.canvas.width,this.canvas.height)
   this.save()
   this.translate(340,48)
   this.scale(1.5,1.5)
   this.fillStyle='#fff'
   this.fillRect(0,0,400,415)
   this.fillStyle='#111'
   if(!window.material){
    for(let i=0;i<16;i++){
     const [a,b]=centre(i)
     for(let x=0;x<7;x++)for(let y=0;y<7;y++)if(black(i,x,y))this.fillRect(a-21+x*6,415-b-21+y*6,6,6)
    }
   }else{
    this.fillStyle='#a57740'
    this.fillRect(170,177.5,60,60)
   }
   this.restore()
  }
 })
 await p.click('#detectBed')
 console.log(await p.innerText('#calibrationResult'))
 await p.screenshot({path:'build/calibration.png'})
 assert.match(await p.innerText('#calibrationResult'),/16\/16/)
 assert.ok(await p.isDisabled('#captureBed'))
 await p.click('#cameraToggle')
 await p.click('#cameraToggle')
 await p.waitForFunction(()=>document.querySelector('#cameraBadge').dataset.live==='true')
 assert.match(await p.innerText('#calibrationResult'),/Saved/)
 await p.evaluate(()=>{window.material=true})
 await p.check('#planeCheck')
 await p.click('#captureBed')
 await p.waitForSelector('#bedPhotoTools')
 const start=await p.innerText('#position')
 await p.click('#photoPlace')
 await p.click('#bed')
 console.log(start,await p.innerText('#position'))
 await p.screenshot({path:'build/placed.png'})
 const [x,y]=(await p.innerText('#position')).match(/[0-9.]+/g).map(Number)
 assert.ok(Math.abs(x-185)<1&&Math.abs(y-192.5)<1)
 await p.evaluate(()=>document.querySelector('#undo').click())
 assert.equal(await p.innerText('#position'),start)
 await p.click('summary[aria-label="Modify"]')
 await p.click('[data-command="registerSelection"]')
 await p.fill('#regName','Corner jig')
 await p.click('#regSave')
 const rect=await p.locator('#regMap').boundingBox()
 for(const [x,y] of [[100,100],[130,100],[100,130]]){
  await p.mouse.click(rect.x+x/400*rect.width,rect.y+(1-y/415)*rect.height)
 }
 await p.fill('#regTol','2')
 assert.ok(await p.isEnabled('#regApply'),await p.innerText('#regResult'))
 await p.selectOption('#regLoad','0')
 assert.equal(await p.inputValue('#mark02'),'')
 assert.ok(await p.isDisabled('#regApply'))
 for(const [i,[x,y]] of [[100,100],[100,130],[70,100]].entries()){
  await p.fill('#mark'+i+'2',String(x));await p.fill('#mark'+i+'3',String(y))
 }
 assert.match(await p.innerText('#regResult'),/90.000°/)
 await p.evaluate(()=>{window.realNow=Date.now;Date.now=()=>window.realNow()+310000})
 await p.click('#regApply')
 assert.match(await p.innerText('#regResult'),/expired/)
 await p.evaluate(()=>{Date.now=window.realNow})
 await p.fill('#regTol','0.5')
 await p.click('#regApply')
 assert.match(await p.innerText('#position'),/70.*100/)
 await p.evaluate(()=>document.querySelector('#undo').click())
 assert.equal(await p.innerText('#position'),start)
 await p.click('#photoClear')
 assert.ok(await p.isHidden('#bedPhotoTools'))
 console.log('Detection, saved mapping, snapshot, placement and undo passed')
}finally{
 await p.screenshot({path:'build/calibration-end.png'}).catch(()=>{})
 await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
}

import {workspacePage} from './workspace-test-ui.mjs'
import {_electron as electron} from 'playwright'
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
const dir=path.resolve('build/rehearsal-'+randomUUID())
mkdirSync(dir)
const app=await electron.launch({args:['.'],env:{...process.env,LASERTOOL_USER_DATA:dir,LASERTOOL_TEST_HIDDEN:'1'}})
const raw=await app.firstWindow(),p=workspacePage(raw)
raw.setDefaultTimeout(6000)
const errors=[]
raw.on('pageerror',err=>errors.push(err.message))
try{
 await p.waitForFunction(()=>!document.getElementById('objects').disabled)
 await p.locator('#postChoice').selectOption('grbl')
 await p.waitForFunction(()=>document.querySelector('.canvas-label').textContent.includes('400 × 415'))
 await p.locator('#operationKind').selectOption('score')
 await p.locator('#operationSpeed').fill('1200')
 await p.locator('#operationPower').fill('18')
 await p.locator('#operationAirAssist').check()
 await p.locator('#applyOperation').click()
 const click=id=>p.locator('#'+id).click()
 await click('labTab')
 await click('labConnect')
 const state=name=>raw.waitForFunction(name=>document.getElementById('labState').textContent===name,name)
 await state('Connected / unready')
 await click('previewTab')
 await click('buildPreview')
 await click('loadLab')
 await state('Prepared (virtual)')
 assert.match(await raw.innerText('#labOutput'),/18.0%.*requested/)
 await click('labStart')
 await raw.waitForFunction(()=>document.getElementById('labOutput').textContent.includes('18.0%')&&document.getElementById('labState').textContent==='Executing queued moves')
 await click('labPause')
 await state('Paused')
 const pos=await raw.innerText('#labCoordinates')
 await raw.waitForTimeout(350)
 assert.equal(await raw.innerText('#labCoordinates'),pos)
 assert.match(await raw.innerText('#labOutput'),/ 0.0%/)
 await click('labResume')
 await state('Executing queued moves')
 await raw.screenshot({path:'build/rehearsal.png'})
 await click('labAbort')
 await state('Aborted')
 assert.deepEqual(errors,[])
 console.log('Virtual job preflight, buffered motion, hold, resume and abort passed')
}finally{
 console.log(await raw.innerText('#labState'),await raw.innerText('#labExecution'),await raw.innerText('#labErrorMessage'),errors)
 await raw.screenshot({path:'build/rehearsal-end.png'}).catch(()=>{})
 await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
}

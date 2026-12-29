import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync,readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
const dir = path.resolve('build/placement-' + randomUUID());
mkdirSync(dir);
const app = await electron.launch({
  ...(process.env.LASERTOOL_EXECUTABLE
    ? { executablePath: process.env.LASERTOOL_EXECUTABLE, args: [] }
    : { args: ['.'] }),
  env: { ...process.env, LASERTOOL_USER_DATA: dir, LASERTOOL_TEST_HIDDEN: '1' },
});
const p = await app.firstWindow();
p.setDefaultTimeout(6000);
const errors = [];
p.on('pageerror', (e) => {
  errors.push(e.message);
  console.log(e.message);
});
try{
 await p.waitForFunction(()=>!document.getElementById('objects').disabled)
 await p.selectOption('#machineChoice','grbl')
 const pos=await p.locator('#openOperationDialog').boundingBox()
 assert.ok(pos.y+pos.height<await p.evaluate(()=>innerHeight))
 await p.click('#previewTab')
 await p.click('#buildPreview')
 await p.waitForSelector('#previewBlocker')
 assert.match(await p.innerText('#previewBlocker'),/speed and power/)
 await p.click('#showPreview')
 assert.ok(await p.isDisabled('#playPreview'))
 await p.click('#modalBlocker button')
 await p.fill('#operationSpeed','1200')
 await p.fill('#operationPower','10')
 await p.click('#confirmOperation')
 await p.click('#previewTab')
 await p.click('#buildPreview')
 await p.waitForFunction(()=>!document.querySelector('#exportGcode').disabled)
 await p.selectOption('#placementMode','bed')
 assert.ok(await p.isDisabled('#exportGcode'))
 await p.fill('#headX','70')
 await p.click('#buildPreview')
 await p.waitForFunction(()=>!document.querySelector('#exportGcode').disabled)
 assert.equal(await p.inputValue('#placementMode'),'bed')
 assert.equal(await p.inputValue('#headX'),'70')
 assert.ok(await p.isHidden('#previewBlocker'))
 const file=dir+'/absolute.nc'
 await app.evaluate(({dialog},f)=>{dialog.showSaveDialog=async()=>({filePath:f,canceled:false})},file)
 await p.click('#exportGcode')
 await p.waitForFunction(()=>document.querySelector('#previewSummary').textContent.includes('absolute.nc'))
 const program=readFileSync(file,'utf8')
 assert.doesNotMatch(program,/^G91$/m)
 assert.match(program,/^G0 X10 Y40$/m)
 await p.fill('#headX','')
 assert.ok(await p.isDisabled('#exportGcode'))
 await p.focus('#headY')
 assert.equal(await p.inputValue('#headX'),'70')
 assert.match(await p.innerText('#previewSummary'),/Invalid head/)
 assert.deepEqual(errors,[])
 console.log('Blocked preview repair, placement invalidation and rebuild passed')
}finally{await app.evaluate(({app})=>app.exit(0)).catch(()=>{})}

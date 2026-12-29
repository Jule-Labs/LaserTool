import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync,readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
const dir = path.resolve('build/raster-' + randomUUID());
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
 await p.evaluate(()=>document.querySelector('#openRaster').click())
 await p.click('#rasDemo')
 await p.waitForFunction(()=>document.querySelector('#rasSize').textContent.includes('cells'))
 assert.ok(await p.isDisabled('#rasExport'))
 await p.fill('#ras_power','8')
 await p.selectOption('#ras_method','floyd')
 await p.selectOption('#ras_rotation','90')
 await p.click('#rasBed')
 await p.waitForFunction(()=>!document.querySelector('#rasExport').disabled)
 await p.fill('#ras_x','1')
 await p.waitForFunction(()=>document.querySelector('#rasInfo').textContent.includes('exceeds'))
 assert.ok(await p.isDisabled('#rasExport'))
 await p.fill('#ras_x','10')
 const save=name=>app.evaluate(({dialog},f)=>{
  dialog.showSaveDialog=async()=>({filePath:f,canceled:false})
  dialog.showOpenDialog=async()=>({filePaths:[f],canceled:false})
 },dir+'/'+name)
 await save('tones.ltraster')
 await p.click('#rasSave')
 await p.waitForFunction(()=>document.querySelector('#rasStatus').textContent.includes('Saved'))
 await p.click('#rasReset')
 await p.click('#rasLoad')
 await p.waitForFunction(()=>document.querySelector('#ras_power').value==='8')
 assert.equal(await p.inputValue('#ras_method'),'floyd')
 assert.equal(await p.inputValue('#ras_rotation'),'90')
 await save('tones.nc')
 await p.click('#rasExport')
 await p.waitForFunction(()=>document.querySelector('#rasStatus').textContent.includes('Exported'))
 assert.match(await p.innerText('#rasStatus'),/verified.*marked cells/)
 const code=readFileSync(dir+'/tones.nc','utf8')
 assert.match(code,/S80\n/)
 assert.ok(code.endsWith('M5 S0\nM9\nM2\n'))
 assert.ok(code.split('\n').filter(l=>l.startsWith('G0 ')).length>100)
 await p.click('#scanTest summary')
 await p.fill('#scanError','.12')
 await p.click('#scanStore')
 await p.click('#scanApply')
 assert.equal(Number(await p.inputValue('#ras_offset')),-.12)
 await p.fill('#ras_speed','2000')
 await p.waitForFunction(()=>document.querySelector('#scanMatch').textContent.includes('2000'))
 assert.ok(await p.isDisabled('#scanApply'))
 assert.equal(await p.inputValue('#ras_offset'),'0')
 await save('calibration.nc')
 await p.click('#scanExport')
 await p.waitForFunction(()=>document.querySelector('#rasStatus').textContent.includes('calibration.nc'))
 assert.equal(readFileSync(dir+'/calibration.nc','utf8').match(/^G0 /gm).length,48)
 assert.deepEqual(errors,[])
 console.log('Raster save, reopen, overscan and export passed',code.length)
}finally{await app.evaluate(({app})=>app.exit(0)).catch(()=>{})}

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
 await p.click('#rasAttach')
 await p.waitForSelector('#studyImage')
 assert.equal(await p.isChecked('#imageEnable'),false)
 await p.click('#imageEdit')
 assert.equal(await p.inputValue('#ras_rotation'),'90')
 await p.click('#rasClose')
 await p.click('[data-open-dialog="operationDialog"]')
 await p.fill('#operationSpeed','1200')
 await p.fill('#operationPower','10')
 await p.click('#confirmOperation')
 await p.check('#imageEnable')
 await p.click('#previewTab')
 await p.selectOption('#placementMode','bed')
 await p.click('#applyPlacement')
 await p.click('#buildPreview')
 await p.waitForFunction(()=>document.querySelector('#showPreview').disabled===false||document.querySelector('#cancelPreview').hidden)
 console.log(await p.innerText('#previewSummary'))
 assert.match(await p.innerText('#previewSummary'),/Image first/)
 assert.ok(await p.isDisabled('#loadLab'))
 await save('mixed.nc')
 await p.click('#exportGcode')
 await p.waitForFunction(()=>document.querySelector('#previewSummary').textContent.includes('mixed.nc'))
 const mixed=readFileSync(dir+'/mixed.nc','utf8')
 assert.equal(mixed.match(/^M2$/gm).length,1)
 assert.match(mixed,/M5 S0\nM9\n\(Vector operations follow\)\n\(LaserTool OFFLINE/)
 await save('mixed.ltstudy')
 await p.evaluate(()=>document.querySelector('#saveStudy').click())
 await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('mixed.ltstudy'))
 const study=JSON.parse(readFileSync(dir+'/mixed.ltstudy','utf8'))
 assert.equal(study.version,13)
 assert.equal(study.layout.image.enabled,true)
 await p.evaluate(()=>document.querySelector('#openStudy').click())
 await p.waitForFunction(()=>!document.querySelector('#objects').disabled)
 await p.click('#layersTab')
 assert.ok(await p.isChecked('#imageEnable'))
 await p.click('#imageRemove')
 assert.ok(await p.isHidden('#studyImage'))
 await p.evaluate(()=>document.querySelector('#undo').click())
 assert.ok(await p.isChecked('#imageEnable'))
 assert.deepEqual(errors,[])
 console.log('Raster save, reopen, overscan and export passed',code.length)
}finally{await app.evaluate(({app})=>app.exit(0)).catch(()=>{})}

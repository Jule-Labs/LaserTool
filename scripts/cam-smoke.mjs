import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync,readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
const dir = path.resolve('build/posts-' + randomUUID());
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
 await p.click('#editLayers')
 const row='#layerTable tbody tr:first-child '
 await p.selectOption(row+'[name=kind]','score')
 await p.fill(row+'[name=speed]','2400')
 await p.fill(row+'[name=power]','10')
 await p.fill(row+'[name=runs]','3')
 await p.fill(row+'[name=cool]','10')
 await p.check(row+'[name=coolAir]')
 await p.fill('#programRuns','2')
 await p.fill('#programCool','5')
 assert.equal(await p.innerText('#coolTotal'),'45 s scheduled cooling')
 await p.fill(row+'[name=sweep]','600')
 await p.click('#applyLayers')
 const save=name=>app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file})},dir+'/'+name)
 await save('repeat.ltstudy')
 await p.evaluate(()=>document.getElementById('saveStudy').click())
 await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('repeat.ltstudy'))
 const study=JSON.parse(readFileSync(dir+'/repeat.ltstudy'))
 assert.equal(study.version,9)
 assert.equal(study.layout.repeat.seconds,5)
 assert.equal(study.layout.layers[0].repeat.sweep,600)
 await p.click('#previewTab')
 await p.click('#buildPreview')
 await p.waitForFunction(()=>document.querySelector('#previewSummary').textContent.includes('45 s cooling'))
 assert.match(await p.innerText('#previewSummary'),/48.0 s air sweeps/)
 console.log(await p.innerText('#previewSummary'))
 await p.click('#showPreview')
 await p.click('#previewReview summary')
 await p.check('#showRevisit')
 assert.match(await p.innerText('#timingSummary'),/5 waits .*45.000 s.*48.000 s sweeps.*shortest revisit/)
 await p.click('#pinTiming')
 await p.click('#closePreview')
 await save('cooling.nc')
 await p.evaluate(()=>document.getElementById('exportGcode').click())
 await p.waitForFunction(()=>document.querySelector('#previewSummary').textContent.includes('cooling.nc'))
 const code=readFileSync(dir+'/cooling.nc','utf8')
 assert.equal(code.match(/G4 P10\n/g)?.length,4)
 assert.equal(code.match(/G4 P5\n/g)?.length,1)
 await p.keyboard.press('Escape')
 await p.click('#layersTab')
 await p.click('#openRelief')
 await p.click('#depthSteps')
 await p.screenshot({path:'build/steps.png'})
 assert.match(await p.innerText('#surfaceSource'),/1 to 8/)
 await p.setInputFiles('#depthFile','examples/Spiral-rotor.stl')
 await p.waitForFunction(()=>document.querySelector('#surfaceSource').textContent.includes('triangles'))
 assert.ok(await p.isEnabled('#depthAdd'))
 await p.focus('#depthView')
 await p.keyboard.press('ArrowLeft')
 await p.screenshot({path:'build/rotor.png'})
 console.log('STL',await p.innerText('#depthInfo'))
 await p.click('#viewMap')
 await p.focus('#depthSlice')
 await p.keyboard.press('ArrowRight')
 assert.match(await p.innerText('#depthLabel'),/Slice 1/)
 await p.click('#depthDemo')
 await p.screenshot({path:'build/relief.png'})
 console.log(await p.innerText('#depthInfo'))
 await p.fill('#depthLevels','4')
 await p.fill('#depthPitch','1')
 await p.click('#depthAdd')
 await p.waitForFunction(()=>document.querySelector('#layerList').options.length===5)
 await p.click('#editLayers')
 assert.equal(await p.inputValue('#programRuns'),'2')
 assert.equal(await p.inputValue(row+'[name=runs]'),'3')
 assert.equal(await p.isChecked('#layerTable tbody tr:last-child [name=include]'),false)
 await p.screenshot({path:'build/repeats.png'})
 await p.uncheck(row+'[name=include]')
 for(let i=2;i<=5;i++){
  const r='#layerTable tbody tr:nth-child('+i+') '
  await p.check(r+'[name=include]')
  await p.fill(r+'[name=speed]','2400')
  await p.fill(r+'[name=power]','10')
 }
 await p.click('#applyLayers')
 await p.click('#previewTab')
 await p.click('#buildPreview')
 await p.waitForFunction(()=>document.querySelector('#previewSummary').textContent.includes('4 included layers'))
 assert.match(await p.textContent('#timingBaseline'),/5 waits .*45.000 s/)
 console.log(await p.innerText('#previewSummary'))
 await p.keyboard.press('Escape')
 await save('slices.ltstudy')
 await p.evaluate(()=>document.getElementById('saveStudy').click())
 await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('slices.ltstudy'))
 await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},dir+'/repeat.ltstudy')
 await p.evaluate(()=>document.getElementById('openStudy').click())
 await p.waitForFunction(()=>document.querySelector('#layerList').options.length===1)
 await p.click('#layersTab')
 await p.click('#editLayers')
 assert.equal(await p.inputValue('#programRuns'),'2')
 assert.equal(await p.inputValue(row+'[name=sweep]'),'600')
 await p.click('[data-close-dialog="layerTable"]')
 await p.evaluate(()=>document.getElementById('newStudy').click())
 await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('Untitled'))
 await p.click('#openRelief')
 await p.fill('#depthLevels','8')
 await p.fill('#depthPitch','0.2')
 await p.setInputFiles('#depthFile','examples/Spiral-rotor.stl')
 await p.waitForFunction(()=>document.querySelector('#surfaceSource').textContent.includes('triangles'))
 await p.click('#depthAdd')
 await p.waitForFunction(()=>document.querySelector('#layerList').options.length===9)
 await save('Spiral-rotor.ltstudy')
 await p.evaluate(()=>document.getElementById('saveStudy').click())
 await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('Spiral-rotor.ltstudy'))
 const rotor=JSON.parse(readFileSync(dir+'/Spiral-rotor.ltstudy'))
 assert.equal(rotor.layout.groups.length,8)
 assert.equal(rotor.layout.groups.flatMap(g=>g.items).length,3241)
 assert.ok(rotor.layout.layers.slice(1).every(l=>!l.include&&l.operation.power===null))
 assert.deepEqual(errors,[])
 console.log('CAM save, reopen, export and relief passed')
}finally{
 await p.screenshot({path:'build/cam-end.png'}).catch(()=>{})
 await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
}

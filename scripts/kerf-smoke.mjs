import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync,readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
const dir = path.resolve('build/kerf-' + randomUUID());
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
 await p.click('[data-open-dialog="operationDialog"]');
 await p.selectOption('#operationKind','cut');
 await p.fill('#operationSpeed','1200');
 await p.fill('#operationPower','10');
 await p.fill('#kerfOffset','-0.1');
 await p.click('#convertKerf');
 assert.equal(await p.inputValue('#operationKerfSide'),'reverse');
 assert.equal(await p.inputValue('#operationKerf'),'0.2');
 await p.selectOption('#operationKerfSide','outside');
 await p.check('#operationReverseCut');
 assert.match(await p.innerText('#kerfHint'),/0.1 mm outside/);
 await p.click('#confirmOperation');
 const file=dir+'/kerf.ltstudy';
 await app.evaluate(({dialog},file)=>{
   dialog.showSaveDialog=async()=>({canceled:false,filePath:file});
   dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});
   dialog.showMessageBox=async()=>({response:1});
 },file);
 await p.evaluate(()=>document.getElementById('saveStudy').click());
 await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('kerf.ltstudy'));
 const study=JSON.parse(readFileSync(file));
 assert.equal(study.version,10);
 assert.equal(study.layout.layers[0].operation.reverseCut,true);
 async function bounds(expected){
   await p.click('#previewTab');
   await p.click('#buildPreview');
   assert.match(await p.innerText('#releaseOrder summary'),/1 closure ·/)
   if(!await p.locator('#releaseOrder').evaluate(el=>el.open))await p.click('#releaseOrder summary')
   await p.click('#releaseOrder button')
   assert.match(await p.innerText('#previewFocusText'),/cut completion/)
   await p.click('#clearPreviewFocus')
   if(!await p.locator('#previewReview').evaluate(el=>el.open))await p.click('#previewReview summary');
   await p.check('#showCutDirection');
   const out=p.locator('#previewBoundsSummary [data-bounds="output"]');
   await out.waitFor({state:'visible'});
   console.log(await out.textContent());
   assert.ok((await out.textContent()).includes(expected));
   await p.click('#closePreview');
   const name=expected.slice(0,6)+'.nc';
   await app.evaluate(({dialog},f)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:f})},dir+'/'+name);
   await p.evaluate(()=>document.getElementById('exportGcode').click());
   await p.waitForFunction(n=>document.querySelector('#previewSummary').textContent.includes(n),name);
   const code=readFileSync(dir+'/'+name,'utf8');
   const moves=[...code.matchAll(/^G[01] X(-?[0-9.]+) Y(-?[0-9.]+)/gm)];
   assert.equal(moves.length,5);
   for(const axis of [1,2]){
     let pos=0;
     const values=moves.map(m=>code.includes('\nG91\n') ? pos+=Number(m[axis]) : Number(m[axis]));
     assert.equal((Math.max(...values)-Math.min(...values)).toFixed(3),expected.slice(0,6));
   }
   console.log('Verified G-code',name);
 }
 await bounds('30.200 × 30.200');
 await p.evaluate(()=>document.getElementById('editLayers').click());
 const side='#layerTable tbody tr:first-child [name=kerfSide]';
 assert.equal(await p.inputValue(side),'outside');
 await p.selectOption(side,'inside');
 await p.click('#applyLayers');
 await bounds('29.800 × 29.800');
 await p.evaluate(()=>document.getElementById('openStudy').click());
 await p.waitForFunction(()=>document.querySelector('#operationSummary').textContent.includes('Outside'));
 await p.click('#layersTab');
 await p.click('[data-open-dialog="operationDialog"]');
 await p.click('#operationCutFields summary');
 await p.fill('#tabCount','4');
 await p.fill('#tabWidth','1.25');
 await p.click('#confirmOperation');
 await app.evaluate(({dialog},f)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:f})},dir+'/tabs.ltstudy');
 await p.evaluate(()=>document.getElementById('saveStudy').click());
 await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('tabs.ltstudy'));
 const tabStudy=JSON.parse(readFileSync(dir+'/tabs.ltstudy'));
 assert.equal(tabStudy.version,11);
 assert.deepEqual(tabStudy.layout.layers[0].operation.tabs,{count:4,width:1.25});
 await p.click('#previewTab');
 await p.click('#buildPreview');
 await p.waitForFunction(()=>document.querySelector('#previewSummary').textContent.includes('4 tab crossings'));
 await app.evaluate(({dialog},f)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:f})},dir+'/tabs.nc');
 await p.click('#exportGcode');
 await p.waitForFunction(()=>document.querySelector('#previewSummary').textContent.includes('tabs.nc'));
 await p.click('#auditLinear')
 await p.waitForFunction(()=>document.querySelector('#auditResult').textContent.includes('matched')||document.querySelector('#auditResult').textContent.includes('failed'))
 console.log(await p.innerText('#auditResult'))
 assert.match(await p.innerText('#auditResult'),/matched.*4 tab gaps/)
 assert.match(await p.innerText('#releaseOrder summary'),/0 closures · 4 tab gaps/)
 const tabs=readFileSync(dir+'/tabs.nc','utf8');
 assert.equal(tabs.match(/M5 S0\nG1 X-?(?:1.25 Y0|0 Y-?1.25) F1200\nM4 S100/g)?.length,4);
 await p.click('#layersTab')
 await p.click('#openOperationDialog')
 await p.selectOption('#tabMode','manual')
 await p.click('#tabInspect')
 await p.waitForSelector('#tabMap')
 const rect=await p.locator('#tabMap').boundingBox()
 console.log(rect);await p.screenshot({path:"build/tabtest.png"})
 await p.mouse.click(rect.x+rect.width/2,rect.y+rect.height*30/360)
 assert.equal(await p.inputValue('#tabCount'),'1')
 await p.mouse.click(rect.x+rect.width/2,rect.y+rect.height*330/360)
 assert.equal(await p.inputValue('#tabCount'),'2')
 await p.click('#confirmOperation')
 await p.click('#previewTab')
 await p.click('#buildPreview')
 await p.waitForFunction(()=>document.querySelector('#previewSummary').textContent.includes('2 tab crossings'))
 await p.click('#auditLinear')
 await p.waitForFunction(()=>document.querySelector('#auditResult').textContent.includes('matched'))
 await app.evaluate(({dialog},f)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:f});dialog.showOpenDialog=async()=>({canceled:false,filePaths:[f]})},dir+'/manual.ltstudy')
 await p.evaluate(()=>document.querySelector('#saveStudy').click())
 await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('manual.ltstudy'))
 const manual=JSON.parse(readFileSync(dir+'/manual.ltstudy','utf8'))
 assert.equal(manual.version,14)
 assert.equal(manual.layout.layers[0].operation.tabs.positions.length,2)
 await p.evaluate(()=>document.querySelector('#openStudy').click())
 await p.waitForFunction(()=>!document.querySelector('#objects').disabled)
 await p.click('#layersTab')
 await p.click('#openOperationDialog')
 assert.equal(await p.inputValue('#tabMode'),'manual')
 assert.equal(await p.inputValue('#tabCount'),'2')
 console.log('Manual tab picking, audit and reopen passed')
 assert.deepEqual(errors,[]);
} finally { await app.evaluate(({app})=>app.exit(0)).catch(()=>{}); }

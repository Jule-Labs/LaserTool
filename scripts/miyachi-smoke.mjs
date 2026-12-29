import {ribbonClick} from './workspace-test-ui.mjs';
import {_electron as electron} from 'playwright';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {decodeDAT} from '../desktop/miyachi.mjs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
const dir=path.resolve('build/miyachi-'+randomUUID());mkdirSync(dir);
const app=await electron.launch({...process.env.LASERTOOL_EXECUTABLE?{executablePath:process.env.LASERTOOL_EXECUTABLE,args:[]}:{args:['.']},env:{...process.env,LASERTOOL_USER_DATA:dir,LASERTOOL_TEST_HIDDEN:'1'}});
const p=await app.firstWindow();p.setDefaultTimeout(6500);
const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
try{
 const open=async(file,button)=>{
  await app.evaluate(({dialog},f)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[f]});dialog.showMessageBox=async()=>({response:1})},path.resolve(file));
  await ribbonClick(p,button);await p.waitForFunction(()=>!document.getElementById('importSvg').disabled);
  assert.equal(await p.textContent('#artworkError'),'');
 };
 const save=async f=>app.evaluate(({dialog},filePath)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath})},f);
 const show=async()=>{await ribbonClick(p,'#openMiyachi');await p.waitForFunction(()=>!document.getElementById('miPlay').disabled&&document.getElementById('miInfo').innerText.includes('verified'))};
 await open('tests/fixtures/miyachi-offline.dat','#openDat');await show();
 assert.match(await p.innerText('#miInfo'),/72.00 × 28.80 mm · 33 paths/);
 await p.click('#miPlay');await p.waitForFunction(()=>Number(document.getElementById('miSeek').value)>0);await p.click('#miPlay');
 await p.selectOption('#miMode',{label:'Frame'});await p.selectOption('#miMode',{label:'Red dot'});
 await p.selectOption('#miMode',{label:'Time study'});
 assert.match(await p.innerText('#miTimes'),/pitch 7.50 µm/);
 await p.click('#miModel summary');
 await p.fill('[data-study="frequency"]','0');
 assert.equal(await p.isDisabled('#miPlay'),true);
 await p.fill('[data-study="frequency"]','10');
 await p.selectOption('#miMode',{label:'Coverage'});
 assert.match(await p.innerText('#miTimes'),/pitch 15.00 µm/);
 await p.selectOption('#miMode',{label:'Red dot'});
 await p.selectOption('#miSlot','3');await p.fill('[data-field="Profiles.MarkSpeed.3"]','175');
 await p.screenshot({path:'build/miyachi.png'});
 await p.selectOption('#miSection','Lens');await p.fill('[data-field="Lens.FocalLength"]','160');
 await p.click('#miApply');await save(dir+'/test.dat');await p.click('#miExport');
 await p.waitForFunction(()=>document.getElementById('miResult').innerText.includes('Saved'));
 const result=decodeDAT(readFileSync(dir+'/test.dat'));assert.equal(result.objects[0].values['Profiles.MarkSpeed.3'],175);
 assert.equal(result.bounds.width,72);assert.equal(result.job['Lens.FocalLength'],undefined);
 await p.click('#miClose');await save(dir+'/test.ltstudy');await ribbonClick(p,'#saveStudy');await p.waitForFunction(()=>!document.getElementById('importSvg').disabled);
 const study=JSON.parse(readFileSync(dir+'/test.ltstudy'));assert.equal(study.version,7);assert.equal(study.layout.miyachi['Lens.FocalLength'],160);
 await open(dir+'/test.ltstudy','#openStudy');await show();await p.selectOption('#miSlot','3');assert.equal(await p.inputValue('[data-field="Profiles.MarkSpeed.3"]'),'175');
 await p.click('#miClose');await ribbonClick(p,'#newStudy');await p.waitForFunction(()=>!document.getElementById('importSvg').disabled);
 await open('tests/fixtures/miyachi-demo.svg','#importSvg');await show();console.log(await p.innerText('#miInfo'));
 await p.click('#miClose');
 await p.click('[data-open-dialog="operationDialog"]');await p.selectOption('#operationKind','score');
 await p.fill('#operationSpeed','1200');await p.fill('#operationPower','10');await p.fill('#operationPasses','2');
 await p.click('#confirmOperation');await show();await p.selectOption('#miSource','planned');
 await p.waitForFunction(()=>!document.getElementById('miSource').disabled);
 console.log('Planned paths',await p.innerText('#miInfo'));assert.match(await p.innerText('#miInfo'),/66 paths/);
 await save(dir+'/toolpaths.dat');await p.click('#miExport');
 await p.waitForFunction(()=>document.getElementById('miResult').innerText.includes('Saved'));
 assert.equal(decodeDAT(readFileSync(dir+'/toolpaths.dat')).objects[0].lines.length,66);
 assert.deepEqual(errors,[]);console.log('Miyachi offline smoke passed',dir)
}finally{
 for(const id of ['artworkError','miResult','miInfo'])console.log(id,await p.locator('#'+id).textContent({timeout:300}).catch(()=>'-'));
 await app.evaluate(({app})=>app.exit(0)).catch(()=>{});
}

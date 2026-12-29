import {ribbonClick} from './workspace-test-ui.mjs';
import {_electron as electron} from 'playwright';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
const dir=path.resolve('build/posts-'+randomUUID());mkdirSync(dir);
const app=await electron.launch({...process.env.LASERTOOL_EXECUTABLE?{executablePath:process.env.LASERTOOL_EXECUTABLE,args:[]}:{args:['.']},env:{...process.env,LASERTOOL_USER_DATA:dir,LASERTOOL_TEST_HIDDEN:'1'}});
const p=await app.firstWindow();p.setDefaultTimeout(6000);
const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
const pick=f=>app.evaluate(({dialog},f)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[f]})},path.resolve(f));
const save=f=>app.evaluate(({dialog},f)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:f})},dir+'/'+f);
const ready=()=>p.waitForFunction(()=>!document.getElementById('postChoice').disabled);
try {
  await ready();
  await p.selectOption('#postChoice','grbl');
  await ready();
  const study=JSON.parse(readFileSync('internal/grbl/testdata/moonfox.json'));
  study.sources[0].text=readFileSync('examples/Moonfox.svg','utf8');
  writeFileSync(dir+'/Moonfox.ltstudy',JSON.stringify(study));
  await pick(dir+'/Moonfox.ltstudy');
  await ribbonClick(p,'#openStudy');
  await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('Moonfox.ltstudy'));
  await p.click('#postOutput');
  assert.equal(await p.isChecked('#outArcs'),false);
  await p.check('#outArcs');
  await save('fit.nc');
  await p.click('#outSave');
  await p.waitForFunction(()=>document.querySelector('#postReview .post-status').innerText.includes('Saved'));
  console.log(await p.innerText('#postReview .post-status'));
  await p.click('[data-close-dialog="postReview"]');
  await p.click('#previewTab');
  await p.click('#buildPreview');
  await p.waitForFunction(()=>!document.getElementById('exportGcode').disabled);
  await p.click('#capabilityReport summary');
  assert.match(await p.innerText('#capabilityReport'),/USB review possible/);
  assert.match(await p.innerText('#capabilityReport'),/Not inspected/);
  await p.click('#capabilityReport summary');
  assert.equal(await p.isChecked('#previewArcs'),false);
  for(const name of ['lines.nc','preview.nc']){
    await save(name);
    if(name==='preview.nc')await p.check('#previewArcs');
    await p.click('#exportGcode');
    await p.waitForFunction(f=>document.querySelector('#previewSummary').textContent.includes(f),name);
  }
  const lines=readFileSync(dir+'/lines.nc','utf8'),fit=readFileSync(dir+'/fit.nc','utf8');
  assert.doesNotMatch(lines,/^G[23] /m);
  assert.match(fit,/^G2 /m);
  assert.match(fit,/^G3 /m);
  assert.equal(readFileSync(dir+'/preview.nc','utf8'),fit);
  await p.click('#capabilityReport summary');
  await p.locator('.review-layer').first().click();
  assert.equal(await p.getAttribute('#layersTab','aria-selected'),'true');
  assert.deepEqual(errors,[]);
  console.log('Both arc exports match. Bytes',lines.length,fit.length);
} finally {
  for(const el of await p.locator('dialog[open] .post-status,#artworkError').all())console.log(await el.textContent());
  await app.evaluate(({app})=>app.exit(0)).catch(()=>{});
}

import {workspacePage} from './workspace-test-ui.mjs';
import {_electron as electron} from 'playwright';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const out=path.resolve('build/import-evidence');mkdirSync(out,{recursive:true});
const executablePath=process.env.LASERTOOL_EXECUTABLE;
const app=await electron.launch({...executablePath?{executablePath,args:[]}:{args:['.']},env:{...process.env,LASERTOOL_USER_DATA:path.join(out,'profile-'+randomUUID())}});
const errors=[];
try{
  const page=workspacePage(await app.firstWindow());page.setDefaultTimeout(7500);page.on('pageerror',e=>errors.push(e.message));
  await page.waitForFunction(()=>document.querySelector('#state').textContent==='Disconnected');
  await page.locator('#postChoice').selectOption('grbl');
  await page.waitForFunction(()=>document.querySelector('.canvas-label').textContent.includes('400 × 415')&&!document.querySelector('#postChoice').disabled);
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#importSvg').disabled);
  const clean=async()=>assert.equal(await page.locator('#artworkError').textContent(),'');
  const choose=async(file,button='#importSvg')=>{
    await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>file?{canceled:false,filePaths:[file]}:{canceled:true,filePaths:[]};},file?path.resolve(file):null);
    await page.locator(button).click();await ready();
  };
  const save=async(name)=>{
    const file=path.join(out,name+'.ltstudy');
    await app.evaluate(({dialog},filePath)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath});},file);
    await page.locator('#saveStudy').click();await ready();await clean();
    return JSON.parse(readFileSync(file));
  };
  const selected=()=>page.locator('#objects').evaluate(el=>[...el.selectedOptions].map(o=>Number(o.value)));
  const count=()=>page.locator('#objects option').count();
  // Normal imports must never prompt to discard an existing study.
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>{throw new Error('Unexpected discard prompt during import');};});
  await choose('tests/fixtures/svg/perforations.svg');await clean();
  await page.locator('#sizeW').fill('80');await page.locator('#applySize').click();
  await page.locator('#posX').fill('40');await page.locator('#posY').fill('70');await page.locator('#applyPosition').click();
  await page.locator('#operationKind').selectOption('fill-line');await page.locator('#operationSpeed').fill('2400');await page.locator('#operationPower').fill('12');await page.locator('#operationAirAssist').check();await page.locator('#applyOperation').click();
  await page.locator('#stockWidth').fill('300');await page.locator('#stockHeight').fill('250');await page.locator('#stockX').fill('5');await page.locator('#stockY').fill('6');await page.locator('#applyStock').click();
  await page.locator('#previewTab').click();await page.locator('#placementAnchor').selectOption('top-right');await page.locator('#headX').fill('100');await page.locator('#applyPlacement').click();await page.locator('#layersTab').click();
  const first=await save('first'),firstCount=first.layout.groups.length;
  // Preserve edits newer than the last save, rather than reconstructing the original layout.
  await page.locator('#bed').focus();await page.keyboard.press('ArrowRight');
  for(const group of first.layout.groups)group.dx+=1;
  await choose('tests/fixtures/svg/diagonal.svg');await clean();
  const total=await count();assert.ok(total>firstCount);
  assert.deepEqual(await selected(),Array.from({length:total-firstCount},(_,i)=>i+firstCount));
  assert.match(await page.locator('.project').textContent(),/^first.ltstudy •$/);
  assert.match(await page.locator('#layerName').inputValue(),/diagonal/);
  assert.equal(await page.locator('#operationSpeed').inputValue(),'');
  assert.equal(await page.locator('#posX').inputValue(),'15');assert.equal(await page.locator('#posY').inputValue(),'16');
  const combined=await save('combined');assert.equal(combined.sources.length,2);
  assert.deepEqual(combined.layout.groups.slice(0,firstCount),first.layout.groups);
  assert.deepEqual(combined.layout.layers.slice(0,first.layout.layers.length),first.layout.layers);
  assert.deepEqual(combined.layout.stock,first.layout.stock);assert.deepEqual(combined.layout.placement,first.layout.placement);
  assert.equal(combined.sources[0].text,readFileSync('tests/fixtures/svg/perforations.svg','utf8'));
  assert.equal(combined.sources[1].text,readFileSync('tests/fixtures/svg/diagonal.svg','utf8'));
  await page.locator('#undo').click();assert.equal(await count(),firstCount);
  assert.deepEqual((await save('undone')).layout,first.layout);
  // Prior edits also remain in history across an import.
  await page.locator('#undo').click();assert.equal(await page.locator('#posX').inputValue(),'40');
  await page.locator('#redo').click();await page.locator('#redo').click();assert.equal(await count(),total);
  assert.deepEqual((await save('redone')).layout,combined.layout);
  // Opening is still an intentional replacement, including its discard guard.
  await choose(path.join(out,'combined.ltstudy'),'#openStudy');await clean();
  assert.equal(await count(),total);assert.deepEqual((await save('reopened')).layout,combined.layout);
  // Cancellation and malformed input leave geometry, settings and source list intact.
  await choose(null);await clean();assert.equal(await count(),total);
  const bad=path.join(out,'invalid.svg');writeFileSync(bad,'<svg><path d="this is not a path"/></svg>');
  await choose(bad);assert.notEqual(await page.locator('#artworkError').textContent(),'');assert.equal(await count(),total);
  assert.deepEqual((await save('after-failed-import')).layout,combined.layout);
  assert.equal(JSON.parse(readFileSync(path.join(out,'after-failed-import.ltstudy'))).sources.length,2);
  // Re-importing the same source must allocate distinct layer/group identities.
  await choose('tests/fixtures/svg/perforations.svg');await clean();
  const repeated=await save('repeated');assert.equal(repeated.sources.length,3);assert.equal(await count(),total+firstCount);
  assert.equal(new Set(repeated.layout.groups.map(g=>g.id)).size,repeated.layout.groups.length);
  assert.equal(new Set(repeated.layout.layers.map(l=>l.id)).size,repeated.layout.layers.length);
  await choose('tests/fixtures/artwork/panels.dxf','#importDxf');await clean();
  assert.equal(await count(),total+firstCount+30);
  const mixed=await save('mixed');assert.equal(mixed.sources.length,4);assert.deepEqual(mixed.layout.groups.slice(0,repeated.layout.groups.length),repeated.layout.groups);
  // New study is explicit and cancellation preserves unsaved work.
  await page.locator('#posX').fill('20');await page.locator('#applyPosition').click();
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:0});});
  await page.locator('#newStudy').click();await ready();assert.equal(await count(),mixed.layout.groups.length);
  await choose(path.join(out,'first.ltstudy'),'#openStudy');assert.equal(await count(),mixed.layout.groups.length);
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1});});
  await page.locator('#newStudy').click();await ready();await clean();assert.equal(await count(),0);
  assert.equal(await page.locator('#undo').isDisabled(),true);assert.equal(await page.locator('#saveStudy').isDisabled(),true);
  await choose('tests/fixtures/svg/ring.svg');await clean();assert.equal(await count(),1);
  const fresh=await save('fresh');assert.equal(fresh.sources.length,1);assert.equal(fresh.layout.stock.width,400);
  await choose(path.join(out,'combined.ltstudy'),'#openStudy');await clean();
  // Both imported logos can still be selected and independently resized after a reopen.
  await page.locator('#objects').selectOption('0');await page.locator('#sizeW').fill('60');await page.locator('#applySize').click();
  const edited=await save('edited');assert.deepEqual(edited.layout.groups.slice(firstCount),combined.layout.groups.slice(firstCount));
  assert.notDeepEqual(edited.layout.groups[0],combined.layout.groups[0]);
  await page.locator('#objects').selectOption(String(firstCount));await page.locator('#sizeW').fill('50');await page.locator('#applySize').click();
  const editedAgain=await save('edited-again');assert.deepEqual(editedAgain.layout.groups.slice(0,firstCount),edited.layout.groups.slice(0,firstCount));
  await choose(path.join(out,'combined.ltstudy'),'#openStudy');await clean();
  await page.locator('#clearSelection').click();await page.locator('#fitArtwork').click();await page.screenshot({path:path.join(out,'two-logos.png')});
  assert.deepEqual(errors,[]);assert.equal((await page.evaluate(()=>window.laserTool.lab('snapshot'))).hardwareEnabled,false);
  const runtime=await app.evaluate(()=>({platform:process.platform,arch:process.arch}));
  writeFileSync(path.join(out,`import-${runtime.platform}-${runtime.arch}.json`),JSON.stringify({passed:true,executable:executablePath||'development',runtime,testedAt:new Date().toISOString(),checks:['two normal SVG imports retain edited geometry and layers','stock and placement preservation','new parts and layer selected','undo/redo and earlier history','two-source save/open roundtrip','cancel and failure atomicity','repeat SVG unique identities','normal DXF adds to SVG workspace','New/Open discard guards','fresh study clears sources','independent logo editing after reopen','hardware disabled'],errors},null,2)+'\n');
  console.log('Additive import regression passed.',runtime);
}finally{
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1});}).catch(()=>{});
  await app.close();
}

import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
const dir = path.resolve('build/lightburn-' + randomUUID());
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
 await p.click('summary[aria-label="File"]')
 await p.click('[data-command="importLightBurn"]')
 const load=async(text)=>{
  await p.setInputFiles('#lbFile',{name:'fixture.lbrn2',mimeType:'application/xml',buffer:Buffer.from(text)})
  await p.waitForFunction(()=>document.querySelector('#lbInfo').textContent||document.querySelector('#lbWarnings').textContent)
 }
 await load('<!DOCTYPE x><LightBurnProject/>')
 assert.ok(await p.isDisabled('#lbConfirm'))
 await load('<LightBurnProject><Shape Type="Path"><V vx="0" vy="0"/><V vx="5" vy="3"/><P T="L" p0="0" p1="1"/></Shape></LightBurnProject>')
 assert.match(await p.innerText('#lbBounds'),/5.000 × 3.000/)
 if(process.env.LB_REFERENCE){
  await load(readFileSync(process.env.LB_REFERENCE,'utf8'))
  console.log(await p.innerText('#lbInfo'),await p.innerText('#lbBounds'),await p.innerText('#lbWarnings'))
  assert.ok(await p.isEnabled('#lbConfirm'))
 }
 await load(`<LightBurnProject FormatVersion="1" MirrorX="True">
 <CutSetting type="Cut"><index Value="2"/><name Value="Outline"/><maxPower Value="80"/></CutSetting>
 <CutSetting type="Scan"><index Value="1"/><name Value="Marks"/><doOutput Value="0"/><hide Value="1"/></CutSetting>
 <Shape Type="Group"><XForm>0 1 -1 0 80 20</XForm><Children>
 <Shape Type="Rect" CutIndex="2" W="40" H="20"><XForm>1 0 0 1 10 5</XForm></Shape>
 <Shape Type="Ellipse" CutIndex="2" Rx="4" Ry="2"><XForm>1 0 0 1 10 5</XForm></Shape>
 <Shape Type="Path" CutIndex="1" VertID="1" PrimID="2"><VertList>V0 0c0x2c0y2V5 0c1x3c1y4V5 4</VertList><PrimList>B0 1L1 2</PrimList></Shape>
 <Shape Type="Path" CutIndex="1" VertID="1" PrimID="2"><XForm>1 0 0 1 2 2</XForm></Shape>
 <Shape Type="Text" CutIndex="1"><BackupPath Type="Path"><VertList>V0 0V1 0V1 1</VertList><PrimList>LineClosed</PrimList></BackupPath></Shape>
 <Shape Type="Text" CutIndex="1" Str="example"/><Shape Type="Bitmap"/>
 </Children></Shape></LightBurnProject>`)
 assert.match(await p.innerText('#lbBounds'),/65.000, 10.000.*20.000 × 40.000/)
 assert.match(await p.innerText('#lbWarnings'),/Text without backup/)
 assert.match(await p.innerText('#lbWarnings'),/Bitmap skipped/)
 assert.match(await p.innerText('#lbWarnings'),/backup outlines/)
 assert.ok(await p.isChecked('#lbFlipX'))
 await p.uncheck('#lbFlipX')
 const file=dir+'/import.ltstudy'
 await app.evaluate(({dialog},f)=>{
  dialog.showSaveDialog=async()=>({filePath:f,canceled:false})
  dialog.showOpenDialog=async()=>({filePaths:[f],canceled:false})
  dialog.showMessageBox=async()=>({response:1})
 },file)
 await p.click('#lbConfirm')
 await p.waitForFunction(()=>!document.querySelector('#lbReview').open)
 await p.evaluate(()=>document.querySelector('#saveStudy').click())
 await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('import.ltstudy'))
 const study=JSON.parse(readFileSync(file,'utf8'))
 assert.equal(study.layout.groups.length,5)
 assert.equal(study.layout.layers.length,2)
 assert.equal(study.layout.layers[1].visible,false)
 assert.ok(study.layout.layers.every(l=>!l.include&&l.operation.power===null&&l.operation.speed===null))
 assert.equal(study.layout.groups[2].shape.nodes[0].out.x,2)
 assert.ok(!JSON.stringify(study).includes('maxPower'))
 await p.click('summary[aria-label="Setup"]')
 await p.click('[data-command="jobVariants"]')
 await p.fill('#varName','Base')
 await p.click('#varSave')
 assert.match(await p.innerText('#varInfo'),/Matches/)
 await p.click('#varClose')
 await p.click('[data-open-dialog="operationDialog"]')
 await p.selectOption('#operationKind','score')
 await p.fill('#operationSpeed','1200')
 await p.fill('#operationPower','10')
 await p.click('#confirmOperation')
 await p.evaluate(()=>document.querySelector('#jobVariants').click())
 assert.match(await p.innerText('#varChanges'),/1200/)
 await p.fill('#varName','Score')
 await p.click('#varSave')
 await p.selectOption('#varList',{label:'Base'})
 await p.click('#varApply')
 await p.evaluate(()=>document.querySelector('#saveStudy').click())
 await p.waitForFunction(()=>!document.querySelector('.project').textContent.includes('•'))
 const saved=JSON.parse(readFileSync(file,'utf8'))
 assert.equal(saved.version,12)
 assert.equal(saved.layout.variants.length,2)
 assert.equal(saved.layout.layers[0].operation.speed,null)
 await p.evaluate(()=>document.querySelector('#openStudy').click())
 await p.waitForFunction(()=>!document.querySelector('#objects').disabled)
 await p.evaluate(()=>document.querySelector('#jobVariants').click())
 await p.selectOption('#varList',{label:'Score'})
 assert.match(await p.innerText('#varChanges'),/1200/)
 await p.click('#varApply')
 assert.deepEqual(errors,[])
 console.log('LightBurn review, transforms, curves, shared lists, disabled layers and saved study passed')
}finally{await app.evaluate(({app})=>app.exit(0)).catch(()=>{})}

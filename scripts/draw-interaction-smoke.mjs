import {ribbonClick} from './workspace-test-ui.mjs';
import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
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
const pick = (f) =>
  app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] });
  }, path.resolve(f));
const save = (f) =>
  app.evaluate(
    ({ dialog }, f) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: f });
    },
    dir + '/' + f,
  );
const ready = () => p.waitForFunction(() => !document.getElementById('postChoice').disabled);
p.on('console', (m) => {
  if (m.type() === 'error') console.log(m.text().slice(0, 200));
});
try {
  await ready();
  const tool = (k) => ribbonClick(p,'[data-tool="' + k + '"]');
  const box = await p.locator('#bed').boundingBox();
  const pt = (x, y) => [box.x + box.width * 0.5 + x, box.y + box.height * 0.5 + y];
  const click = (x, y) => p.mouse.click(...pt(x, y));
  const drag = async (a, b) => {
    await p.mouse.move(...pt(...a));
    await p.mouse.down();
    await p.mouse.move(...pt(...b), { steps: 10 });
    await p.mouse.up();
  };
  const count = () => p.locator('#objects option').count();
  const cmd = async (term) => {
    await p.click('#drawMenu');
    await p.fill('#drawFields input', term);
    await p.locator('#drawCommands button').first().click();
  };
  await tool('Rectangle');
  await drag([-100, -60], [0, 30]);
  assert.equal(await count(), 1);
  assert.equal(await p.innerText('#activeTool'), 'Select');
  const x0 = Number(await p.inputValue('#posX'));
  await ribbonClick(p,'#clearSelection');
  await drag([-50, -60], [-30, -50]);
  await p.click('#drawProps');
  const x = Number(await p.inputValue('#drawFields [name=x]'));
  assert.ok(x > x0);
  assert.equal(x, Number(await p.inputValue('#posX')));
  await p.click('#cancelDraw');
  await tool('Line');
  await drag([30, 15], [90, 30]);
  assert.equal(await count(), 2);
  await p.click('#undo');
  await p.click('#redo');
  assert.equal(await p.locator('#objects option:checked').count(), 1);
  await ribbonClick(p,'#selectAll');
  await ribbonClick(p,'#group');
  assert.equal(await count(), 1);
  await ribbonClick(p,'#ungroup');
  assert.equal(await count(), 2);
  await cmd('Lock selection');
  assert.ok(!(await p.innerText('#drawReadout')).includes('selected'));
  await cmd('Unlock objects');
  await tool('Measure');
  await drag([-60, -20], [60, 30]);
  assert.match(await p.innerText('#drawReadout'), /Δ/);
  await tool('Pen');
  await click(-100, 0);
  await drag([0, -40], [40, 0]);
  await click(90, 0);
  await p.keyboard.press('Enter');
  await tool('Nodes');
  await drag([0, -40], [0, -60]);
  await p.click('#drawProps');
  await p.fill('#drawFields input', 'smooth');
  await p.keyboard.press('Enter');
  await tool('Select');
  await save('interaction.ltstudy');
  await ribbonClick(p,'#saveStudy');
  await ready();
  const study = JSON.parse(readFileSync(dir + '/interaction.ltstudy'));
  assert.deepEqual(
    study.layout.groups.map((g) => g.shape.kind),
    ['Rectangle', 'Line', 'Path'],
  );
  assert.equal(study.layout.groups[2].shape.nodes.length, 3);
  await tool('Polyline');
  await click(40, 0);
  await click(60, 50);
  await p.mouse.dblclick(...pt(80, 0));
  assert.equal(await count(), 4);
  await tool('Spline');
  for(const [x,y] of [[-130,100],[-65,65],[0,100],[65,65],[130,100]])await click(x,y);
  await p.keyboard.press('Enter');
  assert.equal(await p.innerText('#activeTool'),'Nodes');
  await click(0,100);
  await p.click('#drawProps');
  await p.fill('#drawFields input','Handle coordinates');
  await p.keyboard.press('Enter');
  const handle=p.locator('#drawFields input[name=outY]');
  const y=Number(await handle.inputValue())+1;
  await handle.fill(String(y));
  await p.click('#acceptDraw');
  await tool('Text on path');
  await p.fill('#drawFields [name=text]','CAM');
  await p.selectOption('#drawFields [name=font]','roboto-slab');
  await p.selectOption('#drawFields [name=align]','Center');
  await p.click('#acceptDraw');
  assert.equal(await p.innerText('#activeTool'),'Select');
  await p.focus('#bed');
  const before=Number(await p.inputValue('#posX'));
  await p.keyboard.press('ArrowRight');
  await p.click('#drawProps');
  assert.equal(await p.inputValue('#drawFields [name=text]'),'CAM');
  await p.check('#drawFields [name=italic]')
  assert.match(await p.innerText('#fontCoverage'),/Style unavailable/)
  await p.click('#fontCoverage button')
  assert.equal(await p.isChecked('#drawFields [name=italic]'),false)
  await p.fill('#drawFields [name=text]','CAM🚀🚀')
  assert.match(await p.innerText('#fontCoverage'),/Missing 1.*U\+1F680/)
  await p.click('#acceptDraw')
  assert.ok(await p.isVisible('#drawDialog'))
  await p.fill('#drawFields [name=text]','CAM!');
  assert.match(await p.innerText('#fontCoverage'),/4 distinct/)
  await p.click('#acceptDraw');
  assert.ok(Math.abs(Number(await p.inputValue('#posX'))-before)>0.001);
  await save('spline.ltstudy');
  await ribbonClick(p,'#saveStudy');
  await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('spline.ltstudy'));
  const [guide,text]=JSON.parse(readFileSync(dir+'/spline.ltstudy')).layout.groups.slice(-2);
  assert.equal(guide.shape.nodes.length,5);
  assert.equal(guide.shape.nodes[2].out.y,y);
  assert.equal(guide.construction,true);
  assert.equal(text.shape.font,'roboto-slab');
  assert.equal(text.shape.text,'CAM!');
  assert.equal(text.dx,1);
  assert.ok(text.shape.guide.length>5);
  await p.click('#drawProps')
  await p.check('#drawFields [name=detach]')
  await p.click('#acceptDraw')
  await save('flat.ltstudy')
  await ribbonClick(p,'#saveStudy')
  await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('flat.ltstudy'))
  const flat=JSON.parse(readFileSync(dir+'/flat.ltstudy')).layout.groups.at(-1)
  assert.equal(flat.shape.guide,undefined)
  assert.equal(flat.shape.text,'CAM!')
  assert.equal(flat.dx,1)
  assert.equal(flat.shape.x,text.shape.guide[0].x)
  await pick(dir+'/interaction.ltstudy');
  await ribbonClick(p,'#openStudy');
  await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('interaction.ltstudy'));
  await pick(dir+'/spline.ltstudy');
  await ribbonClick(p,'#openStudy');
  await p.waitForFunction(()=>document.querySelector('.project').textContent.includes('spline.ltstudy'));
  assert.equal(await count(),6);
  assert.deepEqual(errors, []);
  console.log('Selection, drag, numeric editing, groups, locking, measurements and nodes passed');
} finally {
  for (const el of await p.locator('dialog[open] .post-status,#artworkError,#drawError').all())
    console.log(await el.textContent());
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

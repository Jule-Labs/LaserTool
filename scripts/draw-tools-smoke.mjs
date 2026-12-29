import {ribbonClick,chooseEntity} from './workspace-test-ui.mjs';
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
  await ribbonClick(p,'#newStudy');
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
  let i = 0;
  for (const name of [
    'Rectangle',
    'Line',
    'Ellipse',
    'Polygon',
    'Star',
    'Arc',
    'Pen',
    'Polyline',
    'Freehand',
    'Text',
    'QR',
    'Barcode',
    'Guide',
    'Trace',
  ]) {
    console.log(name);
    if (name === 'Trace') {
      await p.setInputFiles('#drawImage', {
        name: 'sample.png',
        mimeType: 'image/png',
        buffer: Buffer.from(
          await p.evaluate(() => {
            const c = document.createElement('canvas');
            c.width = c.height = 64;
            const ctx = c.getContext('2d');
            ctx.fillRect(6, 6, 40, 40);
            ctx.clearRect(12, 12, 25, 25);
            return c.toDataURL().split(',')[1];
          }),
          'base64',
        ),
      });
      await p.click('#acceptDraw');
    } else {
      await tool(name);
      if (['Text', 'QR', 'Barcode', 'Rectangle'].includes(name)) {
        await click(-110, -30);
        await p.click('#acceptDraw');
      } else if (name === 'Guide') await click(-50, 0);
      else if (name === 'Arc') {
        await click(-90, 0);
        await click(-10, -50);
        await click(90, 0);
      } else if (['Pen', 'Polyline'].includes(name)) {
        await click(-90, 60);
        await drag([-20, -30], [15, -70]);
        await click(90, 60);
        await p.keyboard.press('Enter');
      } else await drag([-50, -40], [0, 30]);
    }
    assert.equal(await count(), ++i, name);
    await p.click('#undo');
    assert.equal(await count(), i - 1);
    await p.click('#redo');
    assert.equal(await count(), i);
  }
  await tool('Select');
  await ribbonClick(p,'#clearSelection');
  await chooseEntity(p,0);
  await p.click('#drawProps');
  await p.fill('#drawFields [name=tl]', '2');
  await p.click('#acceptDraw');
  await ribbonClick(p,'#copyParts');
  await ready();
  await ribbonClick(p,'#pasteParts');
  await ready();
  assert.equal(await count(), ++i);
  await save('all.ltstudy');
  await ribbonClick(p,'#saveStudy');
  await ready();
  const study = JSON.parse(readFileSync(dir + '/all.ltstudy'));
  assert.equal(study.layout.groups[0].shape.tl, 2);
  await ribbonClick(p,'#newStudy');
  await ready();
  await pick(dir + '/all.ltstudy');
  await ribbonClick(p,'#openStudy');
  await ready();
  assert.equal(await count(), i);
  await ribbonClick(p,'#clearSelection');
  await tool('Line');
  await click(20, 20);
  await p.keyboard.press('Escape');
  assert.equal(await count(), i);
  await p.keyboard.press('Escape');
  await tool('Polyline');
  await click(40, 40);
  await click(90, 10);
  await p.keyboard.press('Escape');
  assert.equal(await count(), i);
  await p.keyboard.press('Escape');
  await p.click('#editLayers');
  await p.selectOption('#layerTable [name=kind]', 'score');
  await p.fill('#layerTable [name=speed]', '1000');
  await p.fill('#layerTable [name=power]', '10');
  await p.click('#applyLayers');
  await p.selectOption('#machineChoice', 'json');
  await ready();
  await save('plan.json');
  await p.click('#postOutput');
  await p.click('#outSave');
  await p.waitForFunction(() =>
    document.querySelector('#postReview .post-status').innerText.includes('Saved'),
  );
  const plan = JSON.parse(readFileSync(dir + '/plan.json'));
  assert.ok(plan.paths.length > 10);
  assert.ok(!plan.originals.some((q) => q.groupId === study.layout.groups.find((g) => g.construction).id));
  await p.click('#postReview [data-close-dialog]');await cmd('Marking batch');
  await p.selectOption('#drawFields [name=kind]', 'Data Matrix');
  await p.fill('#drawFields [name=text]', 'SAME');
  assert.match(await p.innerText('#drawError'), /Duplicate/);
  await p.fill('#drawFields [name=text]', 'LOT-{n}');
  await save('fixture.json');
  await p.click('#drawInfo button');
  await p.waitForFunction(()=>document.querySelector('#drawInfo button').textContent.includes('Saved'));
  assert.equal(JSON.parse(readFileSync(dir+'/fixture.json')).parts[3].content,'LOT-004');
  await p.click('#acceptDraw');
  await p.waitForFunction(()=>!document.querySelector('#drawDialog').open);
  await cmd('Contour-parallel fill');
  await p.fill('#drawFields [name=edge]', '0.01');
  await p.waitForFunction(()=>document.querySelector('#drawInfo').textContent.includes('result paths'));
  await p.click('#cancelDraw');
  await cmd('Circular spiral');
  await p.fill('#drawFields [name=radius]', '3');
  assert.match(await p.innerText('#drawInfo'), /segments/);
  await p.click('#acceptDraw');
  await p.waitForFunction(()=>!document.querySelector('#drawDialog').open);
  assert.deepEqual(errors, []);
  console.log('All drawing tools passed');
} finally {
  for (const el of await p.locator('dialog[open] .post-status,#artworkError,#drawError').all())
    console.log(await el.textContent());
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

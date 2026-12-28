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
  await ribbonClick(p,'#newStudy');
  await ready();
  const tool = (k) => ribbonClick(p,'[data-tool="' + k + '"]');
  const box = await p.locator('#bed').boundingBox();
  const pt = (x, y) => [box.x + box.width * 0.5 + x, box.y + box.height * 0.5 + y];
  const drag = async (a, b) => {
    await p.mouse.move(...pt(...a));
    await p.mouse.down();
    await p.mouse.move(...pt(...b), { steps: 10 });
    await p.mouse.up();
  };
  const count = () => p.locator('#objects option').count();
  await tool('Rectangle');
  await drag([-100, -50], [0, 30]);
  assert.equal(await count(), 1);
  await p.click('#undo');
  assert.equal(await count(), 0);
  await p.click('#redo');
  assert.equal(await count(), 1);
  await tool('Ellipse');
  await drag([-50, -20], [60, 70]);
  assert.equal(await count(), 2);
  await tool('Select');
  await ribbonClick(p,'#selectAll');
  const command = async (term) => {
    await p.click('#drawMenu');
    await p.fill('#drawFields input', term);
    await p.locator('#drawCommands button').first().click();
  };
  await command('Union');
  await p.click('#acceptDraw');
  assert.equal(await count(), 1);
  await p.click('#undo');
  await tool('Text');
  await p.mouse.click(...pt(0, 0));
  await p.fill('[name=text]', 'Test');
  await p.click('#acceptDraw');
  await p.screenshot({ path: 'build/ui.png' });
  assert.equal(await count(), 3);
  await save('demo.ltstudy');
  await ribbonClick(p,'#saveStudy');
  await ready();
  const saved = JSON.parse(readFileSync(dir + '/demo.ltstudy'));
  assert.equal(saved.version, 8);
  assert.equal(saved.layout.groups[2].shape.text, 'Test');
  await ribbonClick(p,'#newStudy');
  await ready();
  await pick(dir + '/demo.ltstudy');
  await ribbonClick(p,'#openStudy');
  await ready();
  assert.equal(await count(), 3);
  await p.selectOption('#postChoice', 'json');
  await ready();
  await save('plan.json');
  await p.click('#postOutput');
  await p.click('#outSave');
  await p.waitForFunction(() =>
    document.querySelector('#postReview .post-status').innerText.includes('Saved'),
  );
  await p.click('[data-close-dialog="postReview"]');
  await save('demo.svg');
  await command('export artwork');
  await p.waitForFunction(() => document.querySelector('#placementStatus').innerText.includes('Exported'));
  assert.ok(readFileSync(dir + '/demo.svg', 'utf8').includes('polygon'));
  await pick('tests/fixtures/miyachi-demo.svg');
  await command('preview import');
  await p.click('#acceptDraw');
  await p.waitForFunction(() => document.querySelectorAll('#objects option').length > 3);
  assert.deepEqual(errors, []);
  console.log('Drawing smoke passed');
} finally {
  await p.screenshot({ path: 'build/end.png' }).catch(() => {});
  for (const el of await p.locator('dialog[open] .post-status,#artworkError,#drawError').all())
    console.log(await el.textContent());
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

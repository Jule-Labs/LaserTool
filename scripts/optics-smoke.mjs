import { ribbonClick } from './workspace-test-ui.mjs';
import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { decodeDAT } from '../desktop/miyachi.mjs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
const dir = path.resolve('build/miyachi-' + randomUUID());
mkdirSync(dir);
const app = await electron.launch({
  ...(process.env.LASERTOOL_EXECUTABLE
    ? { executablePath: process.env.LASERTOOL_EXECUTABLE, args: [] }
    : { args: ['.'] }),
  env: { ...process.env, LASERTOOL_USER_DATA: dir, LASERTOOL_TEST_HIDDEN: '1' },
});
const p = await app.firstWindow();
p.setDefaultTimeout(6500);
const errors = [];
p.on('pageerror', (e) => {
  errors.push(e.message);
  console.log(e.message);
});
const pick = async (file) =>
  app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] });
  }, path.resolve(file));
const save = async (file) =>
  app.evaluate(
    ({ dialog }, f) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: f });
    },
    path.join(dir, file),
  );
try {
  const { writeFileSync } = await import('node:fs');
  const ctb = Buffer.alloc(16900);
  for (let i = 0; i < 4225; i++) {
    ctb.writeUInt16LE(Math.min((i % 65) * 1024, 65535), i * 2);
    ctb.writeUInt16LE(Math.min(Math.floor(i / 65) * 1024, 65535), 8450 + i * 2);
  }
  writeFileSync(dir + '/demo.ctb', ctb);
  writeFileSync(dir + '/demo.TXT', 'name=Demo lens\naperture=10\nfocallength=160\ncalfactor=590\n3D=0');
  if (process.env.SMALL_TEST)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(960, 680));
  await p.waitForFunction(() => !document.querySelector('#postOutput').disabled);
  await ribbonClick(p, '#optics');
  await pick(process.env.LENS_TEST || dir + '/demo.ctb');
  await p.click('#ctbImport');
  await p.waitForFunction(() => document.querySelector('#lensMeta').innerText.includes('590 bits/mm'));
  await p.selectOption('#datUnits', 'field');
  await p.fill('#datFit', '0.01');
  await p.selectOption('#datStroke', 'connected');
  await p.click('#ctbApply');
  await p.waitForFunction(() =>
    document.querySelector('#lensEditor .feedback').textContent.includes('Saved'),
  );
  assert.equal(await p.inputValue('#datFit'), '0.01');
  assert.equal(await p.inputValue('#datStroke'), 'connected');
  await p.screenshot({ path: 'build/lens.png' });
  await p.click('#lensEditor .done');
  await ribbonClick(p, '#openMiyachi');
  await p.waitForFunction(() => !document.getElementById('miPlay').disabled);
  await p.selectOption('#miSection', 'Lens');
  await p.click('#miLens');
  await p.waitForFunction(() => document.querySelector('[data-field="Lens.KFactor"]').value === '590');
  await p.click('#miApply');
  await p.click('#miClose');
  await p.click('#postOutput');
  await save('lens.dat');
  await p.click('#outSave');
  await p.waitForFunction(() =>
    document.querySelector('#postReview .post-status').innerText.includes('Saved'),
  );
  const file = readFileSync(dir + '/lens.dat');
  const model = decodeDAT(file, { scale: 590, fieldUnits: true });
  assert.equal(model.bounds.width, 30);
  await p.click('[data-close-dialog="postReview"]');
  await ribbonClick(p, '#datLab');
  await pick(dir + '/lens.dat');
  await p.click('#datA');
  await p.waitForFunction(() => document.querySelector('#datBody').rows.length === 36);
  await pick('tests/fixtures/miyachi-offline.dat');
  await p.click('#datB');
  await p.waitForFunction(() => document.querySelector('#datFiles').textContent.includes('miyachi-offline'));
  await p.selectOption('#datRecords', '1');
  await p.waitForFunction(() => document.querySelector('#datBody').rows.length === 273);
  assert.match(await p.innerText('#datFiles'),/properties .*vector lists .*raw/);
  await p.check('#datRaw');
  assert.ok(await p.locator('#datBody tr').count()<273);
  await p.uncheck('#datRaw');
  await p.fill('#datFind', 'NativeOutline');
  await p.locator('#datBody button').first().click();
  await p.waitForFunction(() => document.querySelector('#datBytes').textContent.includes('BR_Left_Bottom'));
  assert.match(await p.innerText('#datSpan'), /177 × 177 \(bits × 100\)/);
  await p.fill('#datWidth', '30');
  assert.match(await p.innerText('#datEstimate'), /590 units\/mm/);
  await p.screenshot({ path: 'build/compare.png' });
  await save('copy.dat');
  await p.click('#datCopy');
  await p.waitForFunction(() =>
    document.querySelector('#archiveDialog .feedback').textContent.includes('copy.dat'),
  );
  assert.deepEqual(readFileSync(dir + '/copy.dat'), file);
  await save('compare.json');
  await p.click('#datJson');
  await p.waitForFunction(() =>
    document.querySelector('#archiveDialog .feedback').textContent.includes('compare.json'),
  );
  assert.equal(JSON.parse(readFileSync(dir + '/compare.json')).properties[1].length, 273);
  assert.deepEqual(errors, []);
  console.log('Lens import, field scaling, managed output, comparison and preservation passed');
} finally {
  for (const el of await p.locator('dialog[open] .feedback,dialog[open] .post-status,#artworkError').all())
    console.log(await el.textContent());
  await p.screenshot({ path: 'build/optics-end.png' }).catch(() => {});
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}

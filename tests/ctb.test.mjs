import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCTB } from '../desktop/ctb.mjs';

const txt =
  '\uFEFFTest lens\r\nNAME = Fixture\r\n3D=0\r\nAperture=8\r\nfocallength=100.25\r\ncalfactor=512\r\nExtra=abc=def';
const identity = (length = 16900) => {
  const b = Buffer.alloc(length);
  for (let i = 0; i < 4225; i++) {
    b.writeUInt16LE(Math.min((i % 65) * 1024, 65535), 2 * i);
    b.writeUInt16LE(Math.min(Math.floor(i / 65) * 1024, 65535), 8450 + 2 * i);
  }
  return b;
};

test('CTB planes use file order and an unsigned midpoint, even with a nonzero byte offset', () => {
  const view = Buffer.concat([Buffer.alloc(7), identity()]).subarray(7);
  const lens = parseCTB(view, txt, 'A1');
  assert.equal(lens.name, 'Fixture');
  assert.equal(lens.gridSize, 65);
  assert.equal(lens.aperture, 8);
  assert.equal(lens.focallength, 100.25);
  assert.equal(lens.metadata.extra, 'abc=def');
  assert.equal(lens.nominalSpanMm, 128);
  assert.equal(lens.calfactor, 512);
  assert.equal(lens.maxDeviationBits, 0);
  assert.equal(lens.is3D, false);
  assert.equal(lens.extraBytes, 0);
  assert.deepEqual([lens.x[1], lens.y[1], lens.x[65], lens.y[65]], [1024, 0, 0, 1024]);
  assert.deepEqual([lens.x[2112], lens.y[2112], lens.x[4224], lens.y[4224]], [32768, 32768, 65535, 65535]);
  assert.deepEqual(JSON.parse(JSON.stringify(lens)), lens);
});

test('CTB visualizer reports displacement without changing the table or applying it to scale', () => {
  const bytes = identity();
  bytes.writeUInt16LE(32771, 4224);
  bytes.writeUInt16LE(32764, 8450 + 4224);
  const copy = Buffer.from(bytes);
  const lens = parseCTB(bytes, txt, 'A2');
  assert.equal(lens.maxDeviationBits, 5);
  assert.equal(lens.nominalSpanMm, 128);
  assert.deepEqual(copy, bytes);
});

test('Extended CTB identifies a 3D prefix, leaves extension uninterpreted and checks TXT agreement', () => {
  const bytes = identity(33946);
  const threeD = txt.replace('3D=0', '3D=1');
  const lens = parseCTB(bytes, threeD, 'extended');
  assert.equal(lens.is3D, true);
  assert.equal(lens.extraBytes, 17046);
  assert.throws(() => parseCTB(bytes, txt, 'extended'), /3D/);
  assert.throws(() => parseCTB(identity(), threeD, 'flat'), /3D/);
});

test('Reject damaged tables and ambiguous or invalid descriptions', () => {
  const b = identity();
  for (const bad of [
    Buffer.alloc(16900),
    b.subarray(2),
    Buffer.alloc(16902),
    Uint8Array.of(0xff),
    Buffer.from(b).swap16(),
    null,
  ])
    assert.throws(() => parseCTB(bad, txt, 'invalid'), /CTB/);
  for (const bad of [
    '',
    txt + '\nCALFACTOR=10',
    txt + '\n__proto__=v',
    txt + '\0',
    'a'.repeat(65537),
    txt.replace('3D=0', ''),
    txt.replace('Fixture', ''),
    txt.replace('512', 'Infinity'),
    txt.replace('512', '1e500'),
    txt.replace('512', '-2'),
    txt.replace('512', '0xFF'),
    txt.replace('512', '0'),
    txt.replace('100.25', '123 mm'),
  ])
    assert.throws(() => parseCTB(b, bad, 'invalid'));
  assert.throws(() => parseCTB(b, txt, '../hidden'));
  b.writeUInt16LE(0, 8450 + 4224);
  assert.throws(() => parseCTB(b, txt, 'damaged'), /CTB grid/);
});

test('batch pair import, local storage and DAT scale stay isolated by post processor', async () => {
  const { optics } = await import('../desktop/optics.mjs');
  const { mkdtemp, writeFile, readFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'ctb-check-'));
  try {
    let saved,
      active = 'a',
      paths = [join(dir, 'Demo.CTB')];
    const store = {
      read: async () => structuredClone(saved || { posts: [], lenses: [] }),
      write: async (k, v) => {
        saved = structuredClone(v);
      },
    };
    const config = async () => ({ active, profiles: ['a', 'b'].map((id) => ({ id, kind: 'dat' })) });
    const lab = optics(
      store,
      config,
      { showOpenDialog: async () => ({ filePaths: paths }) },
      () => null,
      (file) => readFile(file),
    );
    await writeFile(paths[0], identity());
    await assert.rejects(lab.run('optics-import'), /matching/);
    await writeFile(join(dir, 'Demo.txt'), txt);
    const [id] = await lab.run('optics-import');
    assert.equal((await lab.run('optics-grid', { id })).name, 'Fixture');
    assert.equal((await lab.options()).scale, 1000);
    await lab.run('optics-apply', { id: 'a', lens: id, fieldUnits: true, managed: true });
    assert.equal((await lab.options()).scale, 512);
    assert.equal((await lab.run('optics-notes'))['Lens.KFactor'], 512);
    active = 'b';
    assert.equal((await lab.options()).scale, 1000);
    await assert.rejects(lab.run('optics-remove', { id }), /Detach/);
    await writeFile(join(dir, 'Z.txt'), txt.replace('3D=0', '3D=1'));
    await writeFile(join(dir, 'Z.ctb'), identity(33946));
    paths.push(join(dir, 'Z.txt'));
    const [, z] = await lab.run('optics-import');
    assert.equal((await lab.run('optics-list')).lenses.length, 2);
    await assert.rejects(lab.run('optics-apply', { id: 'b', lens: z, fieldUnits: true }), /inspection only/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromRecords, readContainer, writeContainer } from '../desktop/dat-container.mjs';
import { inspector } from '../desktop/dat-lab.mjs';
import { readFileSync } from 'node:fs';
const example = readFileSync('tests/fixtures/miyachi-offline.dat');
test('lossless unknown records, duplicate properties, zero lengths, raw metadata and alternate magic', () => {
  const record = fromRecords([
    [
      'Vendor',
      [
        ['opaque', Buffer.alloc(0)],
        ['opaque', Buffer.from([1, 2, 3]), '', 0],
      ],
    ],
  ]);
  record.magic = 0xc0de;
  record.records[0].properties[0].word = 7;
  const bytes = writeContainer(record);
  bytes[100] = 0xff;
  const model = readContainer(bytes);
  assert.equal(model.magic, 0xc0de);
  assert.deepEqual(writeContainer(model), bytes);
  model.records[0].properties[0].bytes = Buffer.alloc(17);
  assert.deepEqual(
    readContainer(writeContainer(model)).records[0].properties[1].bytes,
    Buffer.from([1, 2, 3]),
  );
});
test('inspector compares payloads and re-encodes A without losing bytes', () => {
  const lab = inspector();
  lab.load('a', 'first', example);
  const b = Buffer.from(example);
  b[b.length - 1] ^= 1;
  const view = lab.load('b', 'second', b);
  assert.equal(view.records[1].changes, 1);
  const rows = lab.run({ mode: 'rows', index: 1 });
  const p = rows.find((p) => p.state === 'Changed');
  assert.equal(p.key, 'NativeOutlineList');
  assert.match(lab.run({ mode: 'detail', index: 1, prop: p.a.index }).lines[0], /Jump_Abs/);
  assert.deepEqual(lab.run({ mode: 'copy' }), example);
  assert.equal(JSON.parse(lab.run({ mode: 'report' })).a.name, 'first');
});
test('structural validation rejects overlapping tables, invalid magic and trailing data', () => {
  for (const offset of [0, 4, 8, 12, 16, 20, 226, 230]) {
    const b = Buffer.from(example);
    b.writeInt32LE(-1, offset);
    assert.throws(() => readContainer(b));
  }
  assert.throws(() => readContainer(Buffer.concat([example, Buffer.alloc(1)])));
});

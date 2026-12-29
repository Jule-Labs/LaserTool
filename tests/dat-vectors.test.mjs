import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeVectors, vectorPaths, encodeVectors } from '../desktop/dat-vectors.mjs';

function vectors(...triples) {
  const bytes = Buffer.alloc(triples.length * 12);
  triples.flat().forEach((value, i) => bytes.writeFloatLE(value, 4 * i));
  return decodeVectors(bytes);
}

test('All mapped vector opcodes are labelled and unknown operands stay inspectable', () => {
  const codes = [...Array(43).keys(), 1000, 1001, 1002, 1003];
  const known = vectors(...codes.map((op) => [op, 1, -3]));
  assert.equal(new Set(known.map((v) => v.name)).size, 47);
  assert.equal(known[32].name, 'Set_Laser_Power');
  const unknown = vectors([947, 4.25, -5]);
  assert.deepEqual(unknown[0], { op: 947, x: 4.25, y: -5, name: 'Unknown' });
  assert.throws(() => vectorPaths(unknown), /Unsupported/);
  assert.throws(() => decodeVectors(Buffer.alloc(10)), /Incomplete/);
});

test('Scaled Jump and Mark millimetres and Y-up bounds survive packed little-endian triples', () => {
  const paths = [
    [
      [-36, 1],
      [36, 3],
    ],
    [
      [0, 0],
      [1, -2],
    ],
  ];
  const data = encodeVectors(paths, 1000, false, true);
  assert.equal(data.readFloatLE(4), -36000);
  assert.equal(data.readFloatLE(60), 3);
  const records = decodeVectors(data);
  assert.deepEqual(
    records.slice(0, 4).map(({ op, x, y }) => [op, x, y]),
    [
      [1000, -36000, -2000],
      [1001, -36000, 3000],
      [1002, 36000, 3000],
      [1003, 36000, -2000],
    ],
  );
  assert.deepEqual(vectorPaths(records), { lines: paths, ignored: 0 });
  assert.equal(encodeVectors(paths).length, 48);
});

test('LEC-1 corner codes are contextual, including horizontal and vertical paths', () => {
  for (const lines of [[[[0,0],[1,1]]], [[[0,0],[0,2]]], [[[2,0],[0,0]]]]) {
    const b = encodeVectors(lines, 1, true, 'lec1');
    assert.equal(decodeVectors(b)[0].name, 'Set_Laser_Power');
    const decoded = decodeVectors(b, true);
    assert.deepEqual(decoded.slice(0,4).map(r=>r.name), ['BR_Left_Bottom','BR_Left_Top','BR_Right_Top','BR_Right_Bottom']);
    assert.deepEqual(vectorPaths(decoded, 1, true), {lines, ignored:0});
    b.writeFloatLE(5, 16);
    assert.equal(decodeVectors(b, true)[0].name, 'Set_Laser_Power');
  }
});

test('Field-bit scaling is explicit, finite and bounded on both write and import', () => {
  const paths = [
    [
      [0, 0],
      [25, -25],
    ],
  ];
  const records = decodeVectors(encodeVectors(paths, 590, true));
  assert.equal(records[1].x, 14750);
  assert.deepEqual(vectorPaths(records, 590, true).lines, paths);
  assert.throws(() => encodeVectors(paths, Infinity));
  assert.throws(() => vectorPaths(records, 0));
  assert.throws(() => encodeVectors(paths, 1e38));
  assert.doesNotThrow(() =>
    encodeVectors(
      [
        [
          [-32768, 0],
          [32767, 1],
        ],
      ],
      1,
      true,
    ),
  );
  assert.throws(
    () =>
      encodeVectors(
        [
          [
            [-32768, 0],
            [32768, 1],
          ],
        ],
        1,
        true,
      ),
    /range/,
  );
  assert.throws(() => vectorPaths(vectors([0, 0, 0], [3, 1, -32769]), 590, true), /range/);
});

test('Pen and timing operands cannot become points or join separate jumps', () => {
  const records = vectors(
    [7, 4, 0],
    [0, 0, 0],
    [4, 1, 2],
    [2, 99999, 2],
    [5, 3, 4],
    [6, 5, 6],
    [0, 7, 8],
    [0, 9, 10],
    [3, 11, 12],
    [8, 0, 0],
  );
  assert.deepEqual(vectorPaths(records, 1, true), {
    lines: [
      [
        [0, 0],
        [1, 2],
        [3, 4],
        [5, 6],
      ],
      [
        [9, 10],
        [11, 12],
      ],
    ],
    ignored: 3,
  });
  assert.throws(() => vectorPaths(vectors([8, 0, 0], [0, 0, 0])), /End_List/);
  assert.throws(() => vectorPaths(vectors([3, 0, 0])), /starting/);
  assert.throws(() => vectorPaths(vectors([0, NaN, 0])), /Invalid/);
  for (const op of [18, 22, 23, 24, 29]) {
    assert.throws(() => vectorPaths(vectors([op, 0, 0])), /Unsupported/);
  }
});

test('Center and parameter pairs expand to bounded preview geometry', () => {
  const records = vectors([27, 2000, -1000], [28, 1000, 4], [27, 0, 0], [31, 1, 1000]);
  const {
    lines: [square, spiral],
  } = vectorPaths(records);
  assert.deepEqual(square[0], [3, -1]);
  assert.deepEqual(square[1], [2, 0]);
  assert.equal(square.length, 5);
  assert.deepEqual(square[4], square[0]);
  assert.equal(spiral.length, 10);
  assert.ok(Math.abs(spiral[5][0] + Math.PI) < 1e-8);
  assert.throws(() => vectorPaths(vectors([27, 0, 0])), /Incomplete/);
  assert.throws(() => vectorPaths(vectors([27, 0, 0], [28, 1, 1e8])), /Too many/);
  assert.throws(() => vectorPaths(vectors([27, 0, 0], [28, 1, 2])), /Invalid/);
});

test('connected timing preserves vertices and separates single, open and closed strokes', () => {
  const paths = [
    [[1,1],[2,2]],
    [[3,3],[4,4],[5,4]],
    [[0,0],[1,0],[1,1],[0,1],[0,0]],
  ];
  const decode = (connected) => decodeVectors(encodeVectors(paths, 1000, false, 'lec1', connected), true);
  assert.deepEqual(decode(false).slice(4).map(v=>v.op), [0,3,0,3,3,0,3,3,3,3]);
  assert.deepEqual(decode(true).slice(4).map(v=>v.op), [0,3,0,4,6,0,4,5,5,6]);
  assert.deepEqual(vectorPaths(decode(true)).lines, paths);
});

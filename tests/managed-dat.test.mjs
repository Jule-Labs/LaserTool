import test from 'node:test';
import assert from 'node:assert/strict';
import { managedRecords } from '../desktop/managed-dat.mjs';

const layout = {
  layers: [
    { name: 'μm', visible: false, locked: true, color: '#99C7C4', include: true },
    { name: 'Excluded layer', include: false },
    { name: 'B', include: true },
  ],
  miyachi: { 'Job.WaitTimeout': 0xffffffff, 'Job.PortNum': -1, 'Job.GUIMessage': 'λ', 'Lens.KFactor': 3 },
};
const outline = { name: 'Path 1', vectors: Buffer.alloc(24) };
const names = (rows) => rows.map((row) => row[0]);
const get = (rows, key, slot = 0) => rows.find(([name, , , index]) => name === key && slot === index)[1];

test('Managed job scalars precede ranked, non-markable layers, without excluded layer names', () => {
  const [[type, props]] = managedRecords(layout, [outline]);
  assert.equal(type, 'LECJob');
  assert.equal(props.length, 17 + 2 * 19);
  assert.deepEqual(names(props.slice(0, 17)), [
    'PortNum',
    'GUIMessage',
    'StartTriggerMode',
    'ConfigMode',
    'WaitTimeout',
    'DebounceTime',
    'EnableWaitingOutput',
    'MOTFEnabled',
    'BackgroundColor',
    'CanvasColor',
    'RulerColor',
    'SaveJobEveryCycle',
    'OriginX',
    'OriginY',
    'MousePointerMode',
    'SplitViewPercent',
    'ZoomFactor',
  ]);
  assert.equal(get(props, 'PortNum').readInt32LE(), -1);
  assert.equal(get(props, 'WaitTimeout').readUInt32LE(), 0xffffffff);
  assert.deepEqual(get(props, 'GUIMessage'), Buffer.from([0xbb, 0x03]));
  for (const i of [0, 1]) {
    const rows = props.slice(17 + 19 * i, 36 + 19 * i);
    assert.ok(rows.every(([, , section, rank]) => section === 'Layer' && rank === i));
    assert.equal(get(props, 'LayerName', i).toString('utf16le'), i ? 'B' : 'μm');
    assert.deepEqual(get(props, 'Markable', i), Buffer.of(0));
    assert.equal(rows.at(-1)[0], 'TransfCol');
  }
  assert.equal(get(props, 'OutlColUnsel').toString('utf16le'), '#99C7C4');
  assert.deepEqual(get(props, 'Visible'), Buffer.of(0));
  assert.deepEqual(get(props, 'Locked'), Buffer.of(1));
});

test('Geometry, motor record, eight pens, pass settings and disabled base fields follow wire order', () => {
  const values = {
    'Profiles.LaserPower.6': 4.5,
    'Profiles.MarkSpeed.7': 7.25,
    'Object.NumPasses': 3,
    'MotorSettingsProfile.AssignedAxis': 'Z',
    'Object.MOTFResetJumpDelay': 23,
  };
  const [, [type, props]] = managedRecords(layout, [{ ...outline, values }]);
  assert.equal(type, 'LECVector');
  assert.equal(props.length, 273);
  assert.deepEqual(names(props.slice(0, 7)), [
    'UsePens',
    'NativeOutlineList',
    'AffineTransformArray',
    'Rotation',
    'MarkImageType',
    'MarkOutline',
    'MarkFill',
  ]);
  const affine = get(props, 'AffineTransformArray');
  assert.equal(affine.length, 48);
  assert.deepEqual(
    Array.from({ length: 6 }, (_, i) => affine.readDoubleLE(8 * i)),
    [1, 0, 0, 1, 0, 0],
  );
  assert.equal(get(props, 'MOTFCharResetJumpDelay').readInt32LE(), 23);
  assert.equal(get(props, 'AssignedAxis').toString('utf16le'), 'Z');
  assert.ok(props.slice(44, 62).every(([, , group, rank]) => group === 'MotorSettingsProfile' && !rank));
  for (let i = 0; i < 8; i++) {
    const pens = props.slice(62 + 25 * i, 87 + 25 * i);
    assert.ok(pens.every(([, , group, rank]) => group === 'Profiles' && rank === i));
    assert.equal(pens[0][0], 'MarkSpeed');
    assert.equal(pens.at(-1)[0], 'UseVariablePolydelay');
    assert.equal(get(props, 'LaserPower', i).readFloatLE(), i === 6 ? 4.5 : 0);
    assert.equal(get(props, 'MarkSpeed', i).readDoubleLE(), i === 7 ? 7.25 : 150);
    assert.equal(get(props, 'JumpSpeed', i).readDoubleLE(), 500);
  }
  assert.deepEqual(names(props.slice(-11)), [
    'NumPasses',
    'MarkPassMode',
    'ObjectName',
    'InternalEnable',
    'ExternalEnable',
    'ExternalEnableWord',
    'ExternalEnableLogicMode',
    'NumCyclesToSkip',
    'SkipCyclesOffset',
    'Notes',
    'Selected',
  ]);
  for (const k of ['InternalEnable', 'ExternalEnable', 'MarkOutline', 'MarkFill'])
    assert.deepEqual(get(props, k), Buffer.of(0));
  assert.equal(get(props, 'NumPasses').readInt32LE(), 3);
  assert.equal(get(props, 'Notes').length, 0);
});

test('Native fill is conditional, select flags cannot be supplied, and malformed inputs are rejected', () => {
  const fillVectors = Buffer.alloc(36);
  const [, [, props]] = managedRecords(layout, [{ ...outline, fillVectors }]);
  assert.equal(props.length, 274);
  assert.equal(props[2][0], 'NativeFillList');
  assert.deepEqual(props[2][1], fillVectors);
  assert.deepEqual(get(props, 'MarkFill'), Buffer.of(0));
  for (const bad of [
    { vectors: Buffer.alloc(10) },
    { fillVectors: Buffer.alloc(3) },
    { values: { 'Object.MarkOutline': true } },
    { values: { 'Object.InternalEnable': true } },
    { values: { 'Profiles.MarkSpeed.8': 1 } },
    { values: { 'Object.Selected': true } },
  ]) {
    assert.throws(() => managedRecords(layout, [{ ...outline, ...bad }]));
  }
});

test('A managed polyline round-trips through the generic container and scaled geometry reader', async () => {
  const { encodeDAT, decodeDAT } = await import('../desktop/miyachi.mjs');
  const { readContainer, writeContainer } = await import('../desktop/dat-container.mjs');
  const { newProject } = await import('../desktop/ui/project.mjs');
  const doc = {
    paths: [
      {
        layer: 'Square',
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
          { x: 20, y: 20 },
          { x: 0, y: 20 },
        ],
      },
    ],
  };
  const study = newProject(doc, { groups: [{ dx: 2, dy: 3, items: [{ index: 0, dx: 0, dy: 0 }] }] });
  const options = { scale: 590, fieldUnits: true, managed: true };
  const bytes = encodeDAT(doc, study, null, null, options);
  const container = readContainer(bytes);
  assert.deepEqual(
    container.records.map((r) => r.properties.length),
    [36, 273],
  );
  assert.deepEqual(writeContainer(container), bytes);
  const coords = container.records[1].properties.find(p => p.key === 'NativeOutlineList').bytes;
  assert.equal(coords.readFloatLE(4), -5900);
  assert.equal(coords.readFloatLE(0), 32);
  assert.equal(coords.readFloatLE(48), 0);
  assert.equal(coords.readFloatLE(64), 5900);
  const result = decodeDAT(bytes, options);
  assert.equal(result.bounds.width, 20);
  assert.equal(result.bounds.height, 20);
  assert.equal(result.bounds.count, 5);
});

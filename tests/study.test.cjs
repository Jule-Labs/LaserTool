const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateLayout, initialLayout } = require('../desktop/study.cjs');
const path = (a,b) => ({ points: [{x:a,y:0},{x:b,y:0}], closed:false });
test('endpoint components check real distance across adjacent cells, without healing', () => {
  const doc = { paths: [path(0, 1.0000009), path(1.0000011, 2), path(2.0000546, 3)] };
  const before = JSON.stringify(doc), layout = initialLayout(doc);
  assert.equal(layout.groups.length, 2); assert.equal(layout.groups[0].items.length, 2);
  assert.equal(JSON.stringify(doc), before);
  assert.deepEqual(validateLayout(layout,3),layout);
});
test('study rejects missing, repeated, nonfinite and out of range geometry references', () => {
  const g = { items: [{index:0,dx:0,dy:0}], dx:0,dy:0 };
  assert.throws(() => validateLayout({ groups:[g] },2));
  assert.throws(() => validateLayout({ groups:[g,g] },1));
  assert.throws(() => validateLayout({ groups:[{...g,dx:NaN}] },1));
  assert.throws(() => validateLayout({ groups:[{...g,items:[{index:1,dx:0,dy:0}]}] },1));
  assert.throws(() => validateLayout({ groups:[{...g,items:[{index:0,dx:Infinity,dy:0}]}] },1));
});

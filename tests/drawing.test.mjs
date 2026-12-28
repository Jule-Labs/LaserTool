import test from 'node:test';
import assert from 'node:assert/strict';
import {
  line,
  point,
  arcThrough,
  splitCubic,
  boolean,
  area,
  offsetPaths,
} from '../desktop/ui/draw-geometry.mjs';
const square = (a, b) => line([point(a, a), point(b, a), point(b, b), point(a, b)], true);
test('Arc follows through point and rejects collinear points', () => {
  const arc = arcThrough(point(1, 0), point(0, -1), point(-1, 0));
  assert.equal(arc.sweep, -180);
  assert.equal(arc.radius, 1);
  assert.throws(() => arcThrough(point(0, 0), point(1, 1), point(2, 2)), /collinear/);
});
test('Closed paths have one closing vertex and positive or negative area', () => {
  assert.equal(line(square(1, 3).points, true).points.length, 5);
  assert.throws(() => line([point(1, 1), point(2, 2), point(3, 3)], true), /area/);
});
test('Cubic split preserves the tangent at the midpoint', () => {
  const [, m] = splitCubic({ ...point(0, 0), out: point(0, 4) }, { ...point(4, 0), in: point(4, 4) }, 0.5);
  assert.deepEqual([m.x, m.y, m.in.y, m.out.y], [2, 3, 3, 3]);
});
test('Difference creates a hole with opposite winding', () => {
  const paths = boolean([square(0, 10)], [square(2, 8)], 'Difference');
  assert.equal(paths.length, 2);
  assert.equal(Math.abs(paths.reduce((a, p) => a + area(p.points), 0)), 64);
});
test('Offset grows the outside and rejects collapsed geometry', () => {
  const offset = (d) => offsetPaths([square(0, 10)], d, 'Miter', 'Round', 2);
  assert.equal(Math.abs(area(offset(1)[0].points)), 144);
  assert.throws(() => offset(-6), /collapsed/);
});

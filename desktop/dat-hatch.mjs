import {decodeVectors} from './dat-vectors.mjs';
// Measure only independent jump/mark pairs. Preserve direction (0 vs 180)
// and decline paths with control words, curves or ambiguous zero-length marks.
export function hatchStats(bytes, type = '') {
  if (type.split('.').at(-1) === 'LECVector' && bytes.length >= 48 &&
      decodeVectors(bytes.subarray(0, 48), true)[0]?.bounds) bytes = bytes.subarray(48);
  if (!bytes.length || bytes.length % 24 || bytes.length > 300000 * 12) return;
  const counts = new Map();
  let length = 0, travel = 0, reversals = 0, last;
  for (let i = 0; i < bytes.length; i += 24) {
    if (bytes.readFloatLE(i) !== 0 || bytes.readFloatLE(i + 12) !== 3) return;
    const x = bytes.readFloatLE(i + 4), y = bytes.readFloatLE(i + 8);
    const u = bytes.readFloatLE(i + 16), v = bytes.readFloatLE(i + 20);
    const distance = Math.hypot(u - x, v - y);
    if (!Number.isFinite(distance) || distance === 0) return;
    const degrees = Math.round(Math.atan2(v - y, u - x) * 1800 / Math.PI);
    const angle = degrees === -1800 ? 1800 : degrees;
    if (last) {
      travel += Math.hypot(x - last.u, y - last.v);
      if (Math.abs(last.angle - angle) === 1800) reversals++;
    }
    length += distance;
    last = { u, v, angle };
    counts.set(angle, (counts.get(angle) ?? 0) + 1);
  }
  const round = n => Number(n.toFixed(3));
  return {
    strokes: bytes.length / 24, rawMarkLength: round(length), rawBetweenStrokeTravel: round(travel),
    adjacentReversals: reversals, directionCount: counts.size,
    directions: [...counts].slice(0, 16).map(([angle, strokes]) => ({ degrees: angle / 10, strokes })),
  };
}

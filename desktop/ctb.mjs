// Scanlab legacy correction files. Values describe a sampled optical map in
// file order. Do not apply a second warp to job coordinates.
const gridSize = 65;
const cells = gridSize ** 2;
const twoPlaneBytes = 4 * cells;
const extendedBytes = 8 * cells + 146;

function metadataFrom(text) {
  if (typeof text !== 'string' || text.length > 65536 || /[\0-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(text))
    throw Error('Expected a plain-text lens description of at most 64 KiB.');
  const result = {};
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (!line || /^[;#]/.test(line) || !line.includes('=')) continue;
    const eq = line.indexOf('=');
    const key = line.slice(0, eq).trim().toLowerCase();
    const value = line.slice(eq + 1).trim();
    if (
      !/^[a-z0-9][a-z0-9_.-]{0,63}$/.test(key) ||
      key === 'constructor' ||
      key === 'prototype' ||
      value.includes('\uFFFD') ||
      value.length > 512 ||
      Object.keys(result).length >= 128
    )
      throw Error('Invalid lens description field.');
    if (Object.hasOwn(result, key)) throw Error('Duplicate lens setting: ' + key);
    result[key] = value;
  }
  return result;
}

function positive(value, key) {
  if (
    !value ||
    !/^[+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) ||
    !(Number(value) > 0) ||
    !Number.isFinite(Number(value)) ||
    !Number.isFinite(65536 / Number(value))
  )
    throw Error('Missing or invalid lens setting: ' + key);
  return Number(value);
}

// Pair CTB and TXT by case-insensitive filename stem before calling. The
// on-disk samples themselves contain neither the lens name nor the scale.
export function parseCTB(bytes, txtString, stem) {
  if (typeof stem !== 'string' || !stem.trim() || stem.length > 128 || /[\\/\x00-\x1F]/.test(stem))
    throw Error('Invalid lens filename.');
  if (!(bytes instanceof Uint8Array) || ![twoPlaneBytes, extendedBytes].includes(bytes.byteLength))
    throw Error('Unsupported CTB size. Expected a 16,900-byte 2D or 33,946-byte extended table.');

  const metadata = metadataFrom(txtString);
  const { name } = metadata;
  if (!name || name.length > 160) throw Error('Missing or invalid lens name.');
  const calfactor = positive(metadata.calfactor, 'calfactor');
  const aperture = positive(metadata.aperture, 'aperture');
  const focallength = positive(metadata.focallength, 'focallength');
  const is3D = bytes.byteLength === extendedBytes;
  if (metadata['3d'] !== (is3D ? '1' : '0'))
    throw Error('The TXT 3D setting is missing or does not match the CTB layout.');

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const plane = (offset) => Array.from({ length: cells }, (_, i) => view.getUint16(offset + 2 * i, true));
  const x = plane(0),
    y = plane(2 * cells);
  let maxDeviationBits = 0;
  // No signature or checksum. Reject implausible byte order, discontinuities,
  // flat or reversed axes and folded cells in the supported family.
  // Requiring the primary increment to exceed both cross-axis increments
  // keeps the two edge vectors independent at all four corners of each cell.
  const baseline = (n) => Math.min(n * 1024, 65535);
  for (let i = 0; i < cells; i++) {
    const c = i % gridSize,
      r = Math.floor(i / gridSize);
    const dx = x[i] - x[i - 1],
      dy = y[i] - y[i - gridSize];
    const crossX = x[i] - x[i - gridSize],
      crossY = y[i] - y[i - 1];
    if (
      (c && (dx < 256 || dx > 2048 || Math.abs(crossY) >= 256)) ||
      (r && (dy < 256 || dy > 2048 || Math.abs(crossX) >= 256))
    )
      throw Error('Invalid or unsupported CTB grid at row ' + (r + 1) + ', column ' + (c + 1) + '.');
    maxDeviationBits = Math.max(maxDeviationBits, Math.hypot(x[i] - baseline(c), y[i] - baseline(r)));
  }
  return {
    stem,
    name,
    calfactor,
    aperture,
    focallength,
    gridSize,
    is3D,
    metadata,
    byteLength: bytes.byteLength,
    extraBytes: bytes.byteLength - twoPlaneBytes,
    x,
    y,
    maxDeviationBits,
    nominalSpanMm: 65536 / calfactor,
  };
}

// The generic DAT container owns the original bytes. These views are for
// inspection and offline geometry only. Operands are not necessarily positions.
const opcodes = [
  'Jump_Abs',
  'Laser_On',
  'Long_Delay',
  'Mark_Abs',
  'Pola_Abs',
  'Polb_Abs',
  'Polc_Abs',
  'Set_Pen',
  'End_List',
  'No_Op',
  'Set_Mark_Speed',
  'Write_Analog',
  'Write_Digital',
  'Begin_Character',
  'End_Character',
  'Text_Radius',
  'Text_Radius_Ascent',
  'Text_Radius_Descent',
  'Begin_Pixels',
  'End_Pixels',
  'Laser_Signal_On',
  'Laser_Signal_Off',
  'Jump_Fire',
  'Begin_Circle',
  'End_Circle',
  'Begin_Barcode_Text',
  'End_Barcode_Text',
  'Jump_Circle_Start',
  'Jump_Circle_End',
  'Step_Motor',
  'Wait_For_IO',
  'Jump_Spiral_End',
  'Set_Laser_Power',
  'Baseline_Begin',
  'Baseline_End',
  'Ascender_Begin',
  'Ascender_End',
  'Descender_Begin',
  'Descender_End',
  'Begin_Char_Text',
  'End_Char_Text',
  'Begin_Frame',
  'End_Frame',
];
const corners = ['BR_Left_Bottom', 'BR_Left_Top', 'BR_Right_Top', 'BR_Right_Bottom'];
const controls = new Set([1, 2, 7, 9, 10, 11, 12, 13, 14, 20, 21, 25, 26, 30, 32, 39, 40]);
const maxPoints = 250000,
  maxPaths = 10000;
export function opcodeName(op) {
  return (op >= 1000 ? corners[op - 1000] : opcodes[op]) ?? 'Unknown';
}

function check(condition, message) {
  if (!condition) throw Error(message);
}

export function decodeVectors(buffer, lecVector = false) {
  check(Buffer.isBuffer(buffer) && buffer.length % 12 === 0, 'Incomplete outline vector');
  check(buffer.length <= 10 * 1024 * 1024, 'Vector list exceeds DAT size limit');
  const records = [];
  for (let i = 0; i < buffer.length; i += 12) {
    const op = buffer.readFloatLE(i);
    records.push({ op, name: opcodeName(op), x: buffer.readFloatLE(i + 4), y: buffer.readFloatLE(i + 8) });
  }
  // Legacy LEC-1 vector bounds share opcode numbers with unrelated commands.
  // Only identify the complete leading rectangle in a vector outline.
  if (lecVector && records.length >= 4 && corners.every((_, i) => records[i].op === 32 + i)) {
    const [a, b, c, d] = records;
    if (a.x === b.x && b.y === c.y && c.x === d.x && d.y === a.y && a.x <= c.x && a.y <= c.y)
      corners.forEach((name, i) => Object.assign(records[i], { name, bounds: true }));
  }
  return records;
}

function checkScale(scale) {
  check(Number.isFinite(scale) && scale > 0, 'Expected positive DAT units per millimetre');
}
function checked(value, fieldUnits) {
  check(Number.isFinite(value), 'Nonfinite vector value');
  if (fieldUnits) check(value >= -32768 && value <= 32767, 'Coordinate exceeds signed 16-bit field range');
  return value;
}

// Build a line-only preview. Explicit pen settings, timing and signal changes
// are counted, never interpreted as geometry or forwarded as machine commands.
export function vectorPaths(vectors, scale = 1000, fieldUnits = false, font = false) {
  checkScale(scale);
  const lines = [];
  let line,
    center,
    ended = false,
    ignored = 0,
    count = 0;
  function point(x, y) {
    check(++count <= maxPoints, 'Too many vector points');
    return [checked(checked(x, fieldUnits) / scale), checked(checked(y, fieldUnits) / scale)];
  }
  function finish() {
    if (!line) return;
    if (line.length > 1) {
      check(lines.length < maxPaths, 'Too many subpaths');
      lines.push(line);
    } else ignored++; // unmarked travel
    line = null;
  }

  for (const { op, x, y, bounds } of vectors) {
    check(Number.isInteger(op) && Number.isFinite(x) && Number.isFinite(y), 'Invalid vector triple');
    if (bounds || (op >= 1000 && op <= 1003)) continue; // object bounds
    check(!ended || op === 9, 'Unexpected data after End_List');
    // LECFont stores baseline, ascender and descender guides with its glyphs.
    if (controls.has(op) || (font && op >= 33 && op <= 38)) {
      ignored++;
      continue;
    }
    if (center) {
      check(op === 28 || op === 31, 'Incomplete circle or spiral pair');
      const circle = op === 28;
      const steps = circle ? y : Math.ceil(x * 10);
      check(
        x > 0 && (circle ? Number.isInteger(y) && y >= 3 : y !== 0 && steps >= 2),
        'Invalid circle or spiral parameters',
      );
      check(steps + 1 <= maxPoints - count, 'Too many vector points');
      line = [];
      for (let j = 0; j < steps; j++) {
        const angle = (j * 2 * Math.PI) / (circle ? steps : 10);
        const radius = circle ? x : y * angle;
        line.push(point(center.x + radius * Math.cos(angle), center.y + radius * Math.sin(angle)));
      }
      if (circle) line.push(point(center.x + x, center.y));
      center = null;
      finish();
    } else if (op === 27) {
      finish();
      center = { x: checked(x, fieldUnits), y: checked(y, fieldUnits) };
    } else if (op === 0) {
      finish();
      line = [point(x, y)];
    } else if (op >= 3 && op <= 6) {
      check(line, 'Mark vector has no starting jump');
      line.push(point(x, y));
    } else if (op === 8) {
      ended = true;
    } else {
      throw Error('Unsupported vector opcode ' + op + ' (' + opcodeName(op) + ')');
    }
  }
  check(!center, 'Incomplete circle or spiral pair');
  finish();
  return { lines, ignored };
}

export function encodeVectors(lines, scale = 1000, fieldUnits = false, withBounds = false, connected = false) {
  checkScale(scale);
  check(Array.isArray(lines) && lines.length && lines.length <= maxPaths, 'Invalid number of subpaths');
  let count = 0;
  for (const line of lines) {
    check(Array.isArray(line) && line.length >= 2, 'Incomplete path');
    check((count += line.length) <= maxPoints, 'Too many vector points');
  }
  const bytes = Buffer.alloc((count + (withBounds ? 4 : 0)) * 12);
  let offset = withBounds ? 48 : 0;
  function emit(op, x, y) {
    bytes.writeFloatLE(op, offset);
    bytes.writeFloatLE(x, offset + 4);
    bytes.writeFloatLE(y, offset + 8);
    offset += 12;
  }
  function raw(value) {
    const scaled = checked(checked(value) * scale, fieldUnits);
    return checked(Math.fround(scaled), fieldUnits);
  }
  let left = Infinity,
    bottom = Infinity,
    right = -Infinity,
    top = -Infinity;
  for (const line of lines) {
    for (const [i, pair] of line.entries()) {
      check(Array.isArray(pair) && pair.length === 2, 'Expected XY vector');
      const x = raw(pair[0]),
        y = raw(pair[1]);
      // Each stroke starts with a jump. Connected strokes use polygon delay
      // at internal joins and mark delay at the last endpoint, including closure.
      let op = i ? 3 : 0;
      if (connected && i && line.length > 2)
        op = i === 1 ? 4 : i === line.length - 1 ? 6 : 5;
      emit(op, x, y);
      left = Math.min(left, x);
      right = Math.max(right, x);
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
    }
  }
  if (withBounds) {
    offset = 0;
    const first = withBounds === 'lec1' ? 32 : 1000;
    emit(first, left, bottom);
    emit(first + 1, left, top);
    emit(first + 2, right, top);
    emit(first + 3, right, bottom);
  }
  return bytes;
}

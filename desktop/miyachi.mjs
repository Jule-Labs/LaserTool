import {generateHatch} from './dat-generate-hatch.mjs';
// Bounded offline subset of WinLase LAN 5.1.11.14. Never dispatch jobs.
import { fitStroke, tolerance } from './stroke-fit.mjs';
import { settings, fields, fieldType } from './ui/miyachi-fields.mjs';
import { plan, extent, fromWorkshop } from './ui/miyachi-plan.mjs';
import { readContainer, writeContainer, fromRecords } from './dat-container.mjs';
import { managedRecords, isProfileFlag, wireScalar, vectorHeader } from './managed-dat.mjs';
import { decodeVectors, vectorPaths, encodeVectors } from './dat-vectors.mjs';
const types = {
  int32: 'Int32LE',
  uint32: 'UInt32LE',
  float32: 'FloatLE',
  float64: 'DoubleLE',
  bool: 'UInt8',
};
const width = (t) => (t === 'bool' ? 1 : t === 'float64' ? 8 : 4);
const requireOK = (x, msg = 'Malformed DAT directory') => {
  if (!x) throw Error(msg);
};

function properties(values, global) {
  const out = [];
  for (const [key, value] of Object.entries(settings(values, global).miyachi || {})) {
    const [section, name, slot] = key.split('.');
    if (['Laser', 'Lens'].includes(section)) continue;
    const group = ['Profiles', 'MotorSettingsProfile'].includes(section) ? section : '';
    out.push([name, wireScalar(section, name, fieldType(key, global), value), group, Number(slot || 0)]);
  }
  return out;
}
const zeroPower = Object.fromEntries(Array.from({ length: 8 }, (_, i) => ['Profiles.LaserPower.' + i, 0]));

export function encodeDAT(doc, layout, compiled, field, options = {}) {
  const { scale = 1000, fieldUnits = false, managed = false } = options;
  if(options.generateHatch && (compiled || !managed || !options.nativeFill))
    throw Error('Hatch generation needs artwork outlines and managed native fill.');
  const { objects, bounds } = compiled ? fromWorkshop(compiled, layout) : plan(doc, layout);
  if (field && (bounds.width > field.width + 1e-6 || bounds.height > field.height + 1e-6))
    throw Error(
      'Centred DAT geometry exceeds the ' + field.width + ' × ' + field.height + ' mm machine field.',
    );
  if (tolerance(options.toleranceMM)) {
    if (bounds.count > 250000) throw Error('Too many input points for stroke fitting.');
    for (const o of objects) o.lines = o.lines.map(line => fitStroke(line, options.toleranceMM));
  }
  const encode = lines => encodeVectors(lines, scale, fieldUnits, 'lec1', options.connected === true);
  let hatchBudget = 10000;
  for (const o of objects) {
    if(options.generateHatch){
      const hatch=generateHatch(o.lines,o.values,scale);
      o.values={...o.values,'Object.MarkFillNumPasses':1};
      if(o.values['Object.MarkFillStyle']===1)o.values['Object.MarkFillSlope2']??=90;
      requireOK((hatchBudget-=hatch.length+o.lines.length)>=0,'Too many generated paths across layers.');
      const first=o.values['Object.MarkFillFirst']===true;
      const outline=o.lines;
      o.lines=first?[...hatch,...outline]:[...outline,...hatch];
      o.fillMask=o.lines.map((_,i)=>first?i<hatch.length:i>=outline.length);
    }
    const mode = o.values['Object.MarkPassMode'];
    // Practice writes one cycle for Cut & Clean. Correct older studies
    // where the editor duplicated the Cut & Clean mode into NumPasses.
    if ([2, 3, 4].includes(mode)) o.values = {...o.values, 'Object.NumPasses': 1};
    const count = o.values['Object.NumPasses'];
    if (mode === 1)
      requireOK(Number.isInteger(count) && count >= 1 && count <= 32767, o.name + ' · Enter 1–32,767 passes for Mark multiple times.');
    for (const speed of ['MarkSpeed','JumpSpeed']) {
      const value = o.values['Profiles.' + speed + '.0'];
      requireOK(value === undefined || value > 0, o.name + ' · Pen 0 ' + speed + ' must be positive or unset.');
    }
    const mask = o.fillMask;
    if (options.nativeFill === true && mask?.includes(true) && mask.includes(false)) {
      requireOK(managed, 'Native fill requires the managed DAT schema.');
      const first = mask[0], split = mask.findIndex(flag => flag !== first);
      requireOK(!mask.slice(split).includes(first), 'Interleaved passes require flattened DAT fills.');
      requireOK((o.values['Object.MarkFillFirst'] ?? first) === first, 'MarkFillFirst conflicts with workshop order.');
      const a = o.lines.slice(0,split), b = o.lines.slice(split);
      o.values = {...o.values, 'Object.MarkFillFirst': first};
      o.vectors = encode(first ? b : a);
      o.fillVectors = encode(first ? a : b);
    } else o.vectors = encode(o.lines);
  }
  const records = managed
    ? managedRecords(layout, objects)
    : [
        [
          'LECJob',
          properties({ 'Job.GUIMessage': 'LaserTool offline test only', ...layout.miyachi }, true),
        ],
      ];
  if (!managed)
    for (const { name, values, vectors } of objects) {
      records.push([
        'LECVector',
        [
          ['ObjectName', Buffer.from(name, 'utf16le')],
          ...['InternalEnable', 'ExternalEnable', 'MarkOutline', 'MarkFill'].map((n) => [n, Buffer.alloc(1)]),
          ...vectorHeader(vectors),
          // An omitted power inherits a nonzero value from the CE constructor.
          // Match the managed zero threshold instead of inheriting the CE short-jump default.
          ...properties({ ...zeroPower, ...values, 'Profiles.VariJumpLength.0': values['Profiles.VariJumpLength.0'] ?? 0 }, false),
        ],
      ]);
    }
  const data = writeContainer(fromRecords(records));
  const result = decodeDAT(data, options);
  requireOK(
    result.objects.length === objects.length &&
      objects.every((o, i) => {
        const actual = result.objects[i].lines;
        return (
          o.lines.length === actual.length &&
          o.lines.every(
            (line, j) =>
              line.length === actual[j].length &&
              line.every((p, k) => p.every((v, c) => Math.fround(v * scale) / scale === actual[j][k][c])),
          )
        );
      }),
    'Outline read-back mismatch',
  );
  return data;
}

export function decodeDAT(data, { scale = 1000, fieldUnits = false, nativeFill = false } = {}) {
  const { records, magic } = readContainer(data);
  requireOK(
    magic === 0xf00d && records.length >= 2 && records.length <= 65,
    'Expected F00D with 1–64 entities. Use DAT inspector for other variants.',
  );
  const legacy = records[0].type === 'LanmarkControls.LECJob';
  requireOK(legacy || records[0].type === 'LECJob', 'Missing job descriptor');
  let points = 0,
    paths = 0,
    ignored = 0;
  const objects = [],
    job = {};
  for (const [i, record] of records.entries()) {
    const values = i ? {} : job,
      lines = [], fillLines = [];
    let name = 'Object ' + i;
    for (const { group, key, slot, bytes, word } of record.properties) {
      requireOK(!word);
      const len = bytes.length;
      if (i && !group && key === 'ObjectName') {
        name = bytes.toString('utf16le', 0, Math.min(len, 160)).trim() || name;
        continue;
      }
      if (i && !group && (key === 'NativeOutlineList' || (nativeFill && key === 'NativeFillList'))) {
        if(record.type.split('.').at(-1)==='LECDrill')
          throw Error('Point patterns require DAT inspector. Open the point record there to inspect its sites and pulse count.');
        requireOK(len / 12 <= 300000, 'Too many vector points');
        const result = vectorPaths(decodeVectors(bytes, record.type.split('.').at(-1) === 'LECVector'), scale, fieldUnits,
          record.type.split('.').at(-1) === 'LECFont');
        requireOK(
          (points += result.lines.reduce((n, l) => n + l.length, 0)) <= 250000,
          'Too many expanded points',
        );
        requireOK((paths += result.lines.length) <= 10000, 'Too many subpaths');
        ignored += result.ignored;
        (key === 'NativeFillList' ? fillLines : lines).push(...result.lines);
        continue;
      }
      const section = group || (i ? 'Object' : 'Job');
      if (
        !(i ? ['Object', 'MotorSettingsProfile', 'Profiles'] : ['Job']).includes(section) ||
        !Object.hasOwn(fields[section], key) ||
        slot > (section === 'Profiles' ? 7 : 0)
      ) {
        ignored++;
        continue;
      }
      const field = section + '.' + key + (section === 'Profiles' ? '.' + slot : ''),
        kind = fields[section][key];
      if (!legacy && field === 'Job.BackgroundColor' && len === 4) {
        values[field] = '#' + bytes.readUInt32LE().toString(16).padStart(8, '0').slice(2).toUpperCase();
        continue;
      }
      if (isProfileFlag(group, key) && len === 4) {
        const flag = bytes.readUInt32LE();
        requireOK(flag <= 1, 'Invalid boolean');
        values[field] = Boolean(flag);
        continue;
      }
      requireOK(
        kind === 'utf16le' ? len % 2 === 0 && len <= 4096 : len === width(kind),
        'Unexpected width for ' + field,
      );
      const value = kind === 'utf16le' ? bytes.toString('utf16le') : bytes['read' + types[kind]](0);
      if (kind === 'bool') requireOK(value <= 1, 'Invalid boolean');
      values[field] = kind === 'bool' ? !!value : value;
    }

    settings(values, !i);
    if (i) {
      requireOK(
        lines.length && lines.every((l) => l.length >= 2),
        'Object ' + i + ' has no complete vector outline. Import stopped to avoid missing geometry.',
      );
      if (fillLines.length) {
        if (values['Object.MarkFillFirst']) lines.unshift(...fillLines);
        else lines.push(...fillLines);
      }
      objects.push({ name, lines, values });
    }
  }

  const bounds = extent(objects.flatMap((o) => o.lines));
  return { objects, job, bounds, ignored };
}

export function asSVG(decoded) {
  const { left, top, width, height } = decoded.bounds;
  const w = width + 2,
    h = height + 2;
  const paths = decoded.objects.flatMap((o) =>
    o.lines.map((line) => {
      const d = line
        .map(([x, y], i) => (i ? 'L' : 'M') + (x - left + 1).toFixed(6) + ' ' + (top - y + 1).toFixed(6))
        .join('');
      return '<path d="' + d + '"/>';
    }),
  );
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    w +
    'mm" height="' +
    h +
    'mm" viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" fill="none" stroke="black">' +
    paths.join('') +
    '</svg>';
  requireOK(Buffer.byteLength(svg) <= 4194304, 'Decoded drawing exceeds SVG import limit');
  return svg;
}

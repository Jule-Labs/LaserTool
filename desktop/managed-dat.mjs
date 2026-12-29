// Managed LEC job schema for synthetic offline comparisons. Geometry is already
// transformed and scaled by the planner. This module never configures a device.
import { fields, settings } from './ui/miyachi-fields.mjs';

const layerColors = [
  'LockedCol',
  'OutlColUnsel',
  'OutlColUnselDis',
  'OutlColSelDis',
  'OutlColSel',
  'OutlSegColUnsel',
  'OutlSegColSel',
  'OutlJumpColSelDis',
  'OutlJumpColSel',
  'JumpSegColUnsel',
  'JumpSegColSel',
  'FillColUnsel',
  'FillColSel',
  'FillJumpColSel',
  'TransfCol',
];

const widths = { bool: 1, int32: 4, uint32: 4, float32: 4, float64: 8 };
const writers = {
  bool: 'writeUInt8',
  int32: 'writeInt32LE',
  uint32: 'writeUInt32LE',
  float32: 'writeFloatLE',
  float64: 'writeDoubleLE',
};

function data(type, value) {
  if (type === 'utf16le') {
    if (typeof value !== 'string' || value.length > 2048) throw Error('Invalid DAT text property');
    return Buffer.from(value, 'utf16le');
  }
  const bytes = Buffer.alloc(widths[type]);
  bytes[writers[type]](Number(value ?? 0), 0);
  return bytes;
}

// CE 2.2.30.4 silently ignores mismatched scalar widths. Studio values keep
// their original types. The display colour byte order is an offline convention.
export function isProfileFlag(group, name) {
  return group === 'Profiles' && (name === 'PowerReset' || name === 'UseVariablePolydelay');
}
export function wireScalar(section, name, type, value) {
  if (section === 'Profiles' && (name === 'MarkSpeed' || name === 'JumpSpeed') && !(value > 0))
    throw Error('DAT ' + name + ' must be positive. Clear the override to use the offline default.');
  if (isProfileFlag(section, name)) return data('uint32', value);
  if (section === 'Job' && name === 'BackgroundColor') {
    if (!/^#[a-f0-9]{6}$/i.test(value)) throw Error('Use #RRGGBB for the DAT job background colour');
    return data('uint32', 0xff000000 + Number.parseInt(value.slice(1), 16));
  }
  return data(type, value);
}

export function vectorHeader(outline, fill) {
  const props = [['UsePens', Buffer.of(0), '', 0], ['NativeOutlineList', vectors(outline), '', 0]];
  if (fill != null) props.push(['NativeFillList', vectors(fill), '', 0]);
  const identity = Buffer.alloc(48);
  identity.writeDoubleLE(1, 0);
  identity.writeDoubleLE(1, 24);
  props.push(['AffineTransformArray', identity, '', 0]);
  return props;
}

// Schema order in miyachi-fields is significant. Never serialize user key order.
function scalarRow(section, values, slot = 0, names = Object.keys(fields[section])) {
  const group = section === 'Profiles' || section === 'MotorSettingsProfile' ? section : '';
  return names.map((name) => {
    const key = section + '.' + name + (section === 'Profiles' ? '.' + slot : '');
    const type = fields[section][name];
    const value = values[key] ?? (type === 'utf16le' ? '' : 0);
    return [name, wireScalar(section, name, type, value), group, slot];
  });
}

function jobRecord(layout) {
  const values = {
    'Job.GUIMessage': 'LaserTool offline test only',
    'Job.BackgroundColor': '#000000',
    'Job.CanvasColor': '#FFFFFF',
    'Job.RulerColor': '#808080',
    'Job.ZoomFactor': 1,
    ...settings(layout.miyachi, true).miyachi,
  };
  const props = scalarRow('Job', values);
  // Excluded layers are not part of this export, even when they are visible.
  const layers = layout.layers.filter((layer) => layer.include !== false);
  layers.forEach((layer, rank) => {
    const add = (name, type, value) => props.push([name, data(type, value), 'Layer', rank]);
    add('LayerName', 'utf16le', layer.name);
    add('Visible', 'bool', layer.visible !== false);
    add('Markable', 'bool', false);
    add('Locked', 'bool', layer.locked === true);
    for (const name of layerColors) add(name, 'utf16le', layer.color ?? '#000000');
  });
  return ['LECJob', props];
}

function vectors(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length % 12) {
    throw Error('Expected packed DAT vector triplets');
  }
  return bytes;
}

function vectorRecord(object) {
  const values = settings(object.values, false).miyachi ?? {};
  // The managed writer uses the regular reset delay for both properties.
  // Keep a separately supplied character delay when replaying study metadata.
  values['Object.MOTFCharResetJumpDelay'] ??= values['Object.MOTFResetJumpDelay'] ?? 0;
  // The LEC-1 profile constructor supplies these speeds. Serializing missing
  // speeds as zero instead leads to 0/0 during outline preparation.
  for (let rank = 0; rank < 8; rank++) {
    values['Profiles.MarkSpeed.' + rank] ??= 150;
    values['Profiles.JumpSpeed.' + rank] ??= 500;
  }
  const props = vectorHeader(object.vectors, object.fillVectors);

  const mark = Object.keys(fields.Object).filter((k) => !['Notes', 'NumPasses', 'MarkPassMode'].includes(k));
  for (const row of scalarRow('Object', values, 0, mark)) {
    props.push(row);
    if (row[0] === 'MarkImageType') {
      props.push(['MarkOutline', data('bool', false), '', 0], ['MarkFill', data('bool', false), '', 0]);
    }
  }
  props.push(...scalarRow('MotorSettingsProfile', values));
  for (let rank = 0; rank < 8; rank++) props.push(...scalarRow('Profiles', values, rank));
  props.push(...scalarRow('Object', values, 0, ['NumPasses', 'MarkPassMode']));

  // The inherited base record comes last. Enable bits cannot be overridden.
  const base = (name, type, value) => props.push([name, data(type, value), '', 0]);
  base('ObjectName', 'utf16le', object.name);
  base('InternalEnable', 'bool', false);
  base('ExternalEnable', 'bool', false);
  base('ExternalEnableWord', 'int32', 0);
  base('ExternalEnableLogicMode', 'int32', 0);
  base('NumCyclesToSkip', 'int32', 0);
  base('SkipCyclesOffset', 'int32', 0);
  base('Notes', 'utf16le', values['Object.Notes'] ?? '');
  base('Selected', 'bool', false);
  return ['LECVector', props];
}

export function managedRecords(layout, objects) {
  if (
    !Array.isArray(layout?.layers) ||
    layout.layers.length > 64 ||
    !Array.isArray(objects) ||
    !objects.length ||
    objects.length > 64
  ) {
    throw Error('Expected at most 64 layers and 1–64 DAT polylines');
  }
  return [jobRecord(layout), ...objects.map(vectorRecord)];
}

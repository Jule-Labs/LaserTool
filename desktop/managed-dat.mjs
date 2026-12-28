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

// Schema order in miyachi-fields is significant. Never serialize user key order.
function scalarRow(section, values, slot = 0, names = Object.keys(fields[section])) {
  const group = section === 'Profiles' || section === 'MotorSettingsProfile' ? section : '';
  return names.map((name) => {
    const key = section + '.' + name + (section === 'Profiles' ? '.' + slot : '');
    const type = fields[section][name];
    const value = values[key] ?? (type === 'utf16le' ? '' : 0);
    return [name, data(type, value), group, slot];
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
  return ['LanmarkControls.LECJob', props];
}

function vectors(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length % 12) {
    throw Error('Expected packed DAT vector triplets');
  }
  return bytes;
}

function polylineRecord(object) {
  const values = settings(object.values, false).miyachi ?? {};
  // The managed writer uses the regular reset delay for both properties.
  // Keep a separately supplied character delay when replaying study metadata.
  values['Object.MOTFCharResetJumpDelay'] ??= values['Object.MOTFResetJumpDelay'] ?? 0;
  const props = [['NativeOutlineList', vectors(object.vectors), '', 0]];
  if (object.fillVectors != null) props.push(['NativeFillList', vectors(object.fillVectors), '', 0]);

  // A, B, C, D, Xo, Yo. Our coordinates already include layout transforms.
  const identity = Buffer.alloc(48);
  identity.writeDoubleLE(1, 0);
  identity.writeDoubleLE(1, 24);
  props.push(['AffineTransformArray', identity, '', 0]);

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
  return ['LanmarkControls.MarkerLib.NET.LECPolyline', props];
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
  return [jobRecord(layout), ...objects.map(polylineRecord)];
}

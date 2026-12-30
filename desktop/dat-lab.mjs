import {objectEvidence} from './dat-objects.mjs';
import {inspectionType} from './dat-types.mjs';
import {hatchStats} from './dat-hatch.mjs';
import {circleEvidence} from './dat-circle.mjs';
import { createHash } from 'node:crypto';
import { readContainer, writeContainer } from './dat-container.mjs';
import { decodeVectors } from './dat-vectors.mjs';
import { isProfileFlag } from './managed-dat.mjs';
import { fields } from './ui/miyachi-fields.mjs';
const hash = (b) => createHash('sha256').update(b).digest('hex');
const vector = (p) => ['NativeOutlineList', 'NativeFillList'].includes(p.key) && p.bytes.length % 12 === 0;
const extra = {
  ObjectName: 'utf16le',
  NumSides: 'int32',
  StartAngle: 'int32',
  EndAngle: 'int32',
  CornerRadiusRWU: 'float32',
  SegmentCount: 'int32',
  FontName: 'utf16le',
  TrueType: 'bool',
  FontHeight: 'int32',
  StringValue: 'utf16le',
  UsePens: 'bool',
  InternalEnable: 'bool',
  ExternalEnable: 'bool',
  MarkOutline: 'bool',
  MarkFill: 'bool',
  ExternalEnableWord: 'int32',
  ExternalEnableLogicMode: 'int32',
  NumCyclesToSkip: 'int32',
  SkipCyclesOffset: 'int32',
  Selected: 'bool',
};
function display(p, index, record) {
  const b = p.bytes,
    k = p.key;
  let type = inspectionType(record,p.group,k);
  if (!p.group) type ??= index ? fields.Object[k] || extra[k] : fields.Job[k];
  else if (['Profiles', 'MotorSettingsProfile'].includes(p.group)) type = fields[p.group][k];
  if (vector(p)) return b.length / 12 + ' vector triples';
  if (k === 'AffineTransformArray' && b.length === 48)
    return Array.from({ length: 6 }, (_, i) => b.readDoubleLE(i * 8)).join(', ');
  if (isProfileFlag(p.group, k) && b.length === 4 && b.readUInt32LE() <= 1) return String(!!b.readUInt32LE());
  if (!index && record === 'LECJob' && k === 'BackgroundColor' && b.length === 4 && b[3] === 255)
    return '#' + b.readUInt32LE().toString(16).slice(2).toUpperCase();
  if (type === 'utf16le' && b.length % 2 === 0)
    return JSON.stringify(b.toString('utf16le', 0, 200)) + (b.length > 200 ? '…' : '');
  if (type === 'bool' && b.length === 1 && b[0] < 2) return String(!!b[0]);
  if (type === 'float64' && b.length === 8) return String(b.readDoubleLE());
  if (b.length === 4) {
    if (type === 'float32') return String(b.readFloatLE());
    if (type === 'int32') return String(b.readInt32LE());
    if (type === 'uint32') return String(b.readUInt32LE());
  }
  return undefined;
}
function indexed(record) {
  const counts = new Map();
  return (record?.properties || []).map((p, i) => {
    const key = JSON.stringify([p.group, p.slot, p.key]);
    const n = counts.get(key) || 0;
    counts.set(key, n + 1);
    return { id: key + ':' + n, p, i };
  });
}
function describe(p, i, index, record) {
  const decoded = display(p, index, record);
  const raw = decoded === undefined;
  const value = decoded ?? ('0x' + p.bytes.toString('hex',0,20) + (p.bytes.length > 20 ? '…' : ''));
  return { index:i, offset:p.offset, size:p.bytes.length, value, raw, vector:vector(p) };
}
export function archive(name, bytes) {
  const model = readContainer(bytes);
  if (model.magic === 0xfeed)
    return { name, model, sha: hash(bytes), size: bytes.length, original: Buffer.from(bytes) };
  if (!writeContainer(model).equals(bytes)) throw Error('DAT byte-preservation check failed');
  return { name, model, sha: hash(bytes), size: bytes.length };
}
export function compare(a, b) {
  const rows = [],
    records = [];
  for (let index = 0; index < Math.max(a.model.records.length, b?.model.records.length || 0); index++) {
    const left = a.model.records[index],
      right = b?.model.records[index];
    const map = new Map(indexed(right).map((v) => [v.id, v]));
    const items = [];
    function append(l, r) {
      const p = l?.p || r.p;
      let state = '';
      if (b) {
        if (!l) state = 'Added';
        else if (!r) state = 'Removed';
        else if (!l.p.bytes.equals(r.p.bytes)) state = 'Changed';
        else if (l.p.word !== r.p.word || !l.p.names.equals(r.p.names)) state = 'Header';
        else if (l.i !== r.i) state = 'Moved';
      }
      let firstDifference;
      if (state === 'Changed') {
        const a = l.p.bytes,
          b = r.p.bytes,
          n = Math.min(a.length, b.length);
        let offset = 0;
        while (offset < n && a[offset] === b[offset]) offset++;
        firstDifference = { byte: offset, ...(vector(p) ? { triple: Math.floor(offset / 12) } : {}) };
      }
      items.push({
        firstDifference,
        key: p.key,
        group: p.group,
        slot: p.slot,
        state,
        a: l && describe(l.p, l.i, index, left.type),
        b: r && describe(r.p, r.i, index, right.type),
      });
    }
    for (const l of indexed(left)) {
      append(l, map.get(l.id));
      map.delete(l.id);
    }
    for (const r of map.values()) append(null, r);
    rows.push(items);
    records.push({
      type: left?.type,
      evidence:objectEvidence(left), otherEvidence:objectEvidence(right),
      other: right?.type,
      count: items.length,
      raw: items.filter(item=>item.a?.raw || item.b?.raw).length,
      changes: items.filter((i) => i.state).length,
      offset: left?.start,
      otherOffset: right?.start,
    });
  }
  function coverage(side) {
    let properties=0, raw=0, vectors=0;
    for(const list of rows)for(const item of list){
      const prop=item[side];
      if(!prop)continue;
      properties++;
      if(prop.raw)raw++;
      if(prop.vector)vectors++;
    }
    return {properties,raw,vectors};
  }
  const summary = (f,side) =>
    f && { coverage:coverage(side), name: f.name, size: f.size, sha: f.sha, magic: f.model.magic.toString(16).toUpperCase(),
      markingFlags: f.model.records.slice(1).some(r => r.properties.some(p =>
        !p.group && ['MarkOutline','MarkFill'].includes(p.key) && p.bytes.length===1 && p.bytes[0]===1)) };
  return { summary: { a: summary(a,'a'), b: summary(b,'b'), records }, rows };
}
// Limit work to the selected outline. Measure only explicit linear paths or
// a single circle. Never interpret control operands or travel as coordinates.
function outlineSpan(p, record) {
  const b = p.bytes;
  if (p.key !== 'NativeOutlineList' || !vector(p) || !b.length) return;
  const native = record.type.split('.').at(-1) === 'LECVector';
  const prefix = decodeVectors(b.subarray(0, 48), native);
  let i = prefix[0]?.bounds ? 48 : 0;
  let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
  let jump, marked = false, ended = false;
  const font = record.type.split('.').at(-1) === 'LECFont';
  let points=[], nativePair;
  function include(x, y) {
    left = Math.min(left, x);
    bottom = Math.min(bottom, y);
    right = Math.max(right, x);
    top = Math.max(top, y);
  }
  for (; i < b.length; i += 12) {
    const op = b.readFloatLE(i), x = b.readFloatLE(i + 4), y = b.readFloatLE(i + 8);
    if (!Number.isFinite(x + y)) return;
    if (op === 9 || (font && (op===13 || op===14 || (Number.isInteger(op) && op>=33 && op<=40)))) continue;
    if (ended) return;
    if (op === 8) ended = true;
    else if (op === 0) {
      if(marked)points=null;
      jump = [x,y];
    }
    else if ([3, 4, 5, 6].includes(op) && jump) {
      if(points){
        if(!points.length)points.push(jump);
        if(points.length>=50001)points=null;
        else points.push([x,y]);
      }
      include(...jump);
      include(x, y);
      marked = true;
    } else if (op === 27 && !marked && i + 24 <= b.length && b.readFloatLE(i + 12) === 28) {
      const radius = b.readFloatLE(i + 16), steps = b.readFloatLE(i + 20);
      if (!Number.isFinite(radius) || radius <= 0 || !Number.isInteger(steps) || steps < 3) return;
      nativePair={kind:'27/28 parameters',center:[x,y],diameter:radius*2,segments:steps};
      include(x - radius, y - radius);
      include(x + radius, y + radius);
      marked = true;
      jump = null;
      i += 12;
    } else if (!(op >= 1000 && op <= 1003 && Number.isInteger(op))) return;
  }
  if (marked && (right > left || top > bottom)){
    const circle = points && (nativePair || circleEvidence(points));
    return { width: right-left, height: top-bottom, ...(circle ? {circle} : {}) };
  }
}

export function inspector() {
  let a, b, diff;
  return {
    load(slot, name, bytes) {
      const file = archive(name, bytes);
      if (slot === 'b' && !a) throw Error('Open the first DAT first');
      const result = slot === 'b' ? compare(a, file) : compare(file);
      if (slot === 'b') b = file;
      else {
        a = file;
        b = null;
      }
      diff = result;
      return diff.summary;
    },
    clear() {
      a = b = diff = null;
    },
    run({ mode, index, prop, side, start = 0 }) {
      if (!a) throw Error('Open a DAT first');
      if (mode === 'rows' && Number.isInteger(index)) return diff.rows[index];
      if (mode === 'report') {
        const rawOutlines=[], rawHatches=[];
        for(const [side,file] of [['a',a],['b',b]])if(file)
          for(const [index,record] of file.model.records.entries())
            for(const [prop,p] of record.properties.entries()){
              if(!p.group && p.key==='NativeFillList'){
                const hatch=hatchStats(p.bytes,record.type);
                if(hatch)rawHatches.push({side,index,prop,...hatch});
              }
              const span=outlineSpan(p,record);
              if(span)rawOutlines.push({side,index,prop,...span});
            }
        return JSON.stringify({ ...diff.summary, properties:diff.rows, rawOutlines, rawHatches }, null, 2);
      }
      if (mode === 'extension') {
        // The CE loader chooses scaling by extension, independent of the magic.
        const suffix = /\.(job|dat)$/i.exec(a.name);
        return suffix ? suffix[1].toLowerCase() : a.model.magic === 0xfeed ? 'job' : 'dat';
      }
      if (mode === 'copy') return a.original ? Buffer.from(a.original) : writeContainer(a.model);
      const record = (side === 'b' ? b : a)?.model.records[index];
      const p = record?.properties[prop];
      if (
        !p ||
        !Number.isInteger(index) ||
        !Number.isInteger(prop) ||
        !Number.isSafeInteger(start) ||
        start < 0
      )
        throw Error('Select a property');
      const vectors = vector(p),
        step = vectors ? 12 : 16;
      const bytes = p.bytes.subarray(start * step, (start + 64) * step);
      const lines = vectors
        ? decodeVectors(bytes, start === 0 && record.type.split('.').at(-1) === 'LECVector' && p.key === 'NativeOutlineList').map(({ op, name, x, y }, i) => [start + i, op, name, x, y].join('   '))
        : Array.from(
            { length: Math.ceil(bytes.length / 16) },
            (_, i) =>
              (16 * (start + i)).toString(16).padStart(6, '0') +
              '   ' +
              bytes
                .toString('hex', i * 16, (i + 1) * 16)
                .match(/../g)
                .join(' '),
          );
      return { lines, span: start === 0 ? outlineSpan(p, record) : undefined, vector: vectors, total: Math.ceil(p.bytes.length / step) };
    },
  };
}

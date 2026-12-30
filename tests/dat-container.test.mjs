import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromRecords, readContainer, writeContainer } from '../desktop/dat-container.mjs';
import { inspector } from '../desktop/dat-lab.mjs';
import { readFileSync } from 'node:fs';
const example = readFileSync('tests/fixtures/miyachi-offline.dat');
test('lossless unknown records, duplicate properties, zero lengths, raw metadata and alternate magic', () => {
  const record = fromRecords([
    [
      'Vendor',
      [
        ['opaque', Buffer.alloc(0)],
        ['opaque', Buffer.from([1, 2, 3]), '', 0],
      ],
    ],
  ]);
  record.magic = 0xc0de;
  record.records[0].properties[0].word = 7;
  const bytes = writeContainer(record);
  bytes[100] = 0xff;
  const model = readContainer(bytes);
  assert.equal(model.magic, 0xc0de);
  assert.deepEqual(writeContainer(model), bytes);
  model.records[0].properties[0].bytes = Buffer.alloc(17);
  assert.deepEqual(
    readContainer(writeContainer(model)).records[0].properties[1].bytes,
    Buffer.from([1, 2, 3]),
  );
});
test('inspector compares payloads and re-encodes A without losing bytes', () => {
  const lab = inspector();
  lab.load('a', 'first', example);
  const b = Buffer.from(example);
  b[b.length - 1] ^= 1;
  const view = lab.load('b', 'second', b);
  assert.equal(view.records[1].changes, 1);
  const rows = lab.run({ mode: 'rows', index: 1 });
  const p = rows.find((p) => p.state === 'Changed');
  assert.equal(p.key, 'NativeOutlineList');
  assert.match(lab.run({ mode: 'detail', index: 1, prop: p.a.index }).lines[0], /Jump_Abs/);
  assert.deepEqual(lab.run({ mode: 'copy' }), example);
  assert.equal(JSON.parse(lab.run({ mode: 'report' })).a.name, 'first');
});
test('structural validation rejects overlapping tables, invalid magic and trailing data', () => {
  for (const offset of [0, 4, 8, 12, 16, 20, 226, 230]) {
    const b = Buffer.from(example);
    b.writeInt32LE(-1, offset);
    assert.throws(() => readContainer(b));
  }
  assert.throws(() => readContainer(Buffer.concat([example, Buffer.alloc(1)])));
});
test('FEED job padding survives exact copy and stays inspection only', () => {
  const packed = writeContainer(fromRecords([['LECJob', [['PortNum', Buffer.alloc(4)]]]]));
  for (const gap of [0, 8]) {
    const table = 16 + 206, first = table + 8 + gap;
    const job = Buffer.concat([packed.subarray(0, table + 8), Buffer.alloc(gap), packed.subarray(table + 8), Buffer.alloc(first)]);
    job.writeUInt16LE(0xfeed, 0);
    job.writeInt32LE(job.length - 16, 12);
    job.writeInt32LE(first, table);
    job.writeInt32LE(first + 110, first + 104);
    const lab = inspector();
    lab.load('a', 'sample.job', job);
    assert.equal(lab.run({mode:'extension'}), 'job');
    assert.deepEqual(lab.run({mode:'copy'}), job);
    assert.throws(() => writeContainer(readContainer(job)));
    job[job.length - 1] = 1;
    assert.throws(() => readContainer(job));
  }
});

test('exact copies preserve the extension used for scaling, independently of magic', () => {
  const lab = inspector();
  lab.load('a', 'compare.JOB', example);
  assert.equal(lab.run({mode:'extension'}), 'job');
  assert.deepEqual(lab.run({mode:'copy'}), example);
  lab.load('a', 'compare.job.dat', example);
  assert.equal(lab.run({mode:'extension'}), 'dat');
});

test('inspector measures paths across pages and excludes jumps, bounds and control data', () => {
  function measure(triples) {
    const bytes = Buffer.alloc(triples.length * 12);
    triples.flat().forEach((v, i) => bytes.writeFloatLE(v, 4*i));
    const lab = inspector();
    lab.load('a', 'circle.dat', writeContainer(fromRecords([
      ['LECJob', [['PortNum', Buffer.alloc(4)]]],
      ['LECVector', [['NativeOutlineList', bytes]]],
    ])));
    return lab.run({mode:'detail', index:1, prop:0}).span;
  }
  const bounds = [[32,-500,-500],[33,-500,500],[34,500,500],[35,500,-500]];
  assert.deepEqual(measure([...bounds,[0,100,100],[0,0,0],...Array(70).fill([3,5,0]),[3,20,10]]),
    {width:20,height:10});
  assert.deepEqual(measure([[0,0,0],[4,10,20],[5,30,10],[6,0,0]]), {width:30,height:20});
  assert.deepEqual(measure([[27,4,0],[28,5900,91],[8,0,0]]), {width:11800,height:11800,circle:{kind:'27/28 parameters',center:[4,0],diameter:11800,segments:91}});
  assert.deepEqual(measure([[0,1,1],[3,1,5]]),{width:0,height:4});
  for (const extra of [[32,0,0],[2,50,5],[3,Infinity,0],[27,10,0]]) {
    assert.equal(measure([[0,0,0],[3,10,0],extra]),undefined);
  }
  assert.equal(measure([[0,5,8]]), undefined);
});

test('circle evidence separates vertex fit and chord error and excludes partial or repeated turns',()=>{
 const ring=Array.from({length:96},(_,i)=>[i?3:0,80+5900*Math.cos(i*Math.PI/48),-70+5900*Math.sin(i*Math.PI/48)]);
 ring.push([3,5980,-70]);
 function report(triples){
   const b=Buffer.alloc(triples.length*12);
   triples.flat().forEach((v,i)=>b.writeFloatLE(v,4*i));
   const lab=inspector();
   lab.load('a','ref.dat',writeContainer(fromRecords([['LECJob',[['PortNum',Buffer.alloc(4)]]],['LECVector',[['NativeOutlineList',b]]]])));
   const result=JSON.parse(lab.run({mode:'report'})).rawOutlines[0];
   assert.deepEqual(result.circle,lab.run({mode:'detail',index:1,prop:0}).span.circle);
   return result.circle;
 }
 const c=report(ring);
 assert.ok(Math.abs(c.diameter-11800)<.001 && Math.abs(c.center[0]-80)<.001 && Math.abs(c.center[1]+70)<.001);
 assert.equal(c.direction,'CCW');
 assert.ok(c.vertexError<.001 && c.pathError>3 && c.pathError<3.2);
 assert.equal(report(ring.slice(0,-1)),undefined);
 assert.equal(report([...ring,...ring.slice(1)]),undefined);
 assert.equal(report([...ring,...ring]),undefined);
 assert.equal(report(ring.map(([op,x,y])=>[op,x,y*1.1])),undefined);
});

test('namespaced F00D job preserves only the observed reserved directory slot',()=>{
  const model=fromRecords([['LanmarkControls.LECJob',[['PortNum',Buffer.alloc(4)]]]]);
  model.records[0].reservedEntry=true;
  const bytes=writeContainer(model);
  assert.equal(bytes.readUInt32LE(222),238);
  const lab=inspector();
  lab.load('a','reserved.dat',bytes);
  assert.deepEqual(lab.run({mode:'copy'}),bytes);
  for(const off of [16,222,230,237]){
    const bad=Buffer.from(bytes);
    bad[off]^=1;
    assert.throws(()=>readContainer(bad));
  }
});

test('inspection coverage includes raw fields and resolves types per file and group',()=>{
  const lab=inspector();
  const data=type=>writeContainer(fromRecords([
    ['LanmarkControls.LECJob',[['BackgroundColor',Buffer.from('AB','utf16le')]]],
    [type,[['NumRows',Buffer.of(2,0,0,0)],['NumPoints',Buffer.of(5)],
      ['StartHour',Buffer.of(7,0,0,0),'TimeShifts'],['StartHour',Buffer.alloc(4),'Unknown'],
      ['NativeOutlineList',Buffer.alloc(12)],['Unknown',Buffer.alloc(0)]]]
  ]));
  const a=data('LanmarkControls.MarkerLib.NET.LECDrill');
  lab.load('a','a.dat',a);
  const result=lab.load('b','b.dat',data('LECBarcode'));
  assert.deepEqual(result.a.coverage,{properties:7,raw:3,vectors:1});
  assert.deepEqual(result.b.coverage,{properties:7,raw:4,vectors:1});
  assert.equal(result.records[1].raw,4);
  assert.equal(lab.run({mode:'rows',index:0})[0].a.value,'"AB"');
  const rows=lab.run({mode:'rows',index:1});
  assert.equal(rows[0].a.value,'2');
  assert.equal(rows[0].b.raw,true);
  assert.equal(rows[2].a.value,'7');
  assert.deepEqual(lab.run({mode:'copy'}),a);
});

test('point evidence counts sites only and rejects malformed point patterns',()=>{
  const number=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n);return b};
  const sites=[[-50,25],[0,25],[50,25],[50,-25],[0,-25]];
  const triples=[[22,-50,25],[22,-50,25],...sites.flatMap(([x,y])=>[[22,x,y],[20,0,0],[2,1300,0],[21,0,0]])];
  const b=Buffer.alloc(triples.length*12);
  triples.flat().forEach((v,i)=>b.writeFloatLE(v,4*i));
  const read=()=>{
    const bytes=writeContainer(fromRecords([['LECJob',[]],['LECDrill',[
      ['NumRows',number(2)],['NumColumns',number(3)],['DotPulseCount',number(7)],
      ['NumPoints',number(5)],['NativeOutlineList',b]
    ]]]));
    const lab=inspector();
    const result=lab.load('a','points.dat',bytes).records[1].evidence;
    assert.deepEqual(lab.run({mode:'copy'}),bytes);
    return result;
  };
  const result=read();
  assert.equal(result.count,5);
  assert.equal(result.pulses,7);
  assert.deepEqual(result.sites,sites.map(([x,y])=>({x,y,delay:1300})));
  for(const [offset,v] of [[4,0],[36,21],[52,NaN],[64,9],[76,Infinity]]){
    const old=b.readFloatLE(offset);
    b.writeFloatLE(v,offset);assert.equal(read().kind,'unknown-points');b.writeFloatLE(old,offset);
  }
});

test('barcode evidence avoids treating shared CodeType 16 as a unique identifier',()=>{
  for(const [code,expected] of [[8,'Code 39'],[10,'Code 93'],[11,'Code 128'],[12,'Interleaved 2 of 5'],[16,undefined],[17,'QR Code'],[19,undefined]]){
    const bytes=writeContainer(fromRecords([['LECJob',[]],['LECBarcode',[['CodeType',Buffer.of(code,0,0,0)]]]]));
    const lab=inspector();
    assert.equal(lab.load('a','barcode.dat',bytes).records[1].evidence.symbology,expected);
    assert.equal(lab.run({mode:'rows',index:1})[0].a.value,String(code));
  }
});

import {spawnSync} from 'node:child_process';
test('coverage audit separates exact copies from geometry and continues after an invalid input',()=>{
  const run=spawnSync(process.execPath,['scripts/dat-coverage.mjs','README.md','tests/fixtures/miyachi-offline.dat'],{encoding:'utf8'});
  assert.equal(run.status,1);
  const report=JSON.parse(run.stdout);
  assert.equal(report.files,2);
  assert.equal(report.exactCopies,1);
  assert.equal(report.editableOutlines,1);
  assert.equal(report.instructions['0 Jump_Abs'],33);
  assert.equal(report.issues[0].input,1);
  assert.ok(!run.stdout.includes('miyachi-offline'));
});

test('shared barcode identifiers report preference matches only as clues',()=>{
  for(const [pref,expected] of [[1,undefined],[66577,'Data Matrix'],[12289,'PDF417']]){
    const p=Buffer.alloc(4);p.writeInt32LE(pref);
    const bytes=writeContainer(fromRecords([['LECJob',[]],['LECBarcode',[['CodeType',Buffer.of(16,0,0,0)],['Preferences',p]]]]));
    const evidence=inspector().load('a','barcode.dat',bytes).records[1].evidence;
    assert.equal(evidence.symbology,undefined);
    assert.equal(evidence.sampleMatch,expected);
  }
});

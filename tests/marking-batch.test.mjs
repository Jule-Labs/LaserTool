import test from 'node:test';
import assert from 'node:assert/strict';
import {markingBatch} from '../desktop/ui/marking-batch.mjs';
const values={kind:'Text',size:2,start:9,digits:3,count:2,columns:2,pitchX:60,pitchY:10,x:1,y:2,
 date:'2026-01-02',text:'{part}-{n}-{date}',records:'part,lot\r\n"A,B",1\r\n"X""Y",2\r\n'};
const batch=v=>markingBatch({...values,...v},{width:130,height:40});
test('batch placement, quoting, leading zeros and literal substitutions',()=>{
 const {manifest,paths}=batch({});
 assert.deepEqual(manifest.parts.map(p=>p.content),['A,B-009-2026-01-02','X"Y-010-2026-01-02']);
 assert.deepEqual(manifest.parts[1].centerMM,[91,7]);
 assert.ok(paths.length>5);
 for(const kind of ['Data Matrix','QR','Barcode']){
   const {paths}=batch({kind,text:'{n}',size:8});
   assert.ok(paths.length>10&&paths.every(l=>l.closed));
   for(const l of paths)assert.deepEqual(l.points[0],l.points.at(-1));
   assert.ok(paths.every(l=>l.points.every(p=>p.y>=3&&p.y<=11)));
 }
});
test('reject duplicates, bad dates, malformed CSV, overflowing labels and cells',()=>{
 for(const bad of [{text:'same'},{date:'2026-02-31'},{records:'part\nx'}, {records:'part\n"1\n"2'},
  {records:'part,part\na,b\nc,d'}, {text:'{missing}'},{size:30},{x:30},{count:0}])assert.throws(()=>batch(bad));
});

import {geometry} from '../desktop/ui/draw-geometry.mjs';
test('module heights follow symbol scale and Code 128 height stays in mm',()=>{
 for(const kind of ['QR','Data Matrix','Barcode'])for(const width of [7,35]){
   const paths=geometry({kind,width,height:6,margin:10,x:0,y:0,text:'1234'});
   const y=paths.flatMap(l=>l.points.map(p=>p.y));
   if(kind==='Barcode')assert.ok(Math.abs(Math.max(...y)-6)<1e-10);
   else{
     const x=paths.flatMap(l=>l.points.map(p=>p.x));
     assert.ok(Math.abs(Math.max(...x)-Math.max(...y))<1e-10);
     assert.ok(Math.abs(Math.min(...x)-Math.min(...y))<1e-10);
   }
 }
});

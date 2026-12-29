import test from 'node:test';
import assert from 'node:assert/strict';
import {study} from '../desktop/ui/galvo-study.mjs';
const lines=[[[0,0],[1,0],[1,1]],[[11,1],[12,1]]];
const inputs={mark:100,jump:500,frequency:10,spot:40,join:100,end:500,settle:200,connected:true};
test('nominal motion and delay sampling keeps blank jumps separate',()=>{
 const t=study(lines,inputs);
 assert.deepEqual(t.times,{mark:.03,jump:.02,join:.0001,end:.001,settle:.0002});
 assert.equal(t.pitch,10);assert.equal(t.overlap,.75);
 assert.equal(t.sample(.01005/t.total).phase,'join');
 assert.equal(t.sample(.03/t.total).skip,true);
 assert.equal(t.sample(.0407/t.total).phase,'settle');
 assert.equal(t.sample(1).x,12);
 const flat=study(lines,{...inputs,connected:false});
 assert.equal(flat.times.join,0);assert.equal(flat.times.end,.0015);
 assert.equal(study(lines,{...inputs,spot:2}).overlap,0);
 for(const bad of [{mark:0},{spot:NaN},{jump:-1},{end:-1},{frequency:Infinity}])
   assert.throws(()=>study(lines,{...inputs,...bad}));
});

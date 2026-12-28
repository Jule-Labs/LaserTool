import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangeOnBed } from '../desktop/ui/packing.mjs';
import { groupBounds, outsideBed } from '../desktop/ui/layout.mjs';
const bed={width:400,height:415};
function fixture(sizes){const doc={paths:sizes.map(([w,h])=>({points:[{x:0,y:0},{x:w,y:0},{x:w,y:h},{x:0,y:h}]}))};const groups=sizes.map((_,index)=>({id:`g${index}`,items:[{index,dx:0,dy:0,angle:0}],dx:-1000,dy:-200}));return {doc,groups};}
test('shelf arrangement preserves sizes, grouped geometry, margins and inter-part clearance',()=>{
 const {doc,groups}=fixture([[120,200],[90,40],[110,100],[80,80]]),original=structuredClone(groups);
 const placed=arrangeOnBed(doc,groups,bed,{margin:10,gap:5,allowRotation:false});assert.deepEqual(groups,original);
 const boxes=placed.map(g=>groupBounds(doc,[g]));for(const [i,b]of boxes.entries()){assert.equal(outsideBed(b,bed),false);assert.ok(b.minX>=10&&b.minY>=10&&b.maxX<=390&&b.maxY<=405);const old=groupBounds(doc,[original[i]]);assert.equal(b.maxX-b.minX,old.maxX-old.minX);assert.equal(b.maxY-b.minY,old.maxY-old.minY);for(const c of boxes.slice(i+1))assert.ok(b.maxX+5<=c.minX||c.maxX+5<=b.minX||b.maxY+5<=c.minY||c.maxY+5<=b.minY);}
 assert.deepEqual(arrangeOnBed(doc,groups,bed,{margin:10,gap:5,allowRotation:false}),placed);
});
test('rotation is opt-in and a failed arrangement leaves every original part untouched',()=>{
 const {doc,groups}=fixture([[390,370]]),before=structuredClone(groups);
 assert.throws(()=>arrangeOnBed(doc,groups,bed,{margin:10,gap:5,allowRotation:false}),/No fit found/);assert.deepEqual(groups,before);
 const [g]=arrangeOnBed(doc,groups,bed,{margin:10,gap:5,allowRotation:true});assert.equal(g.items[0].matrix[1],1);assert.equal(groupBounds(doc,[g]).maxY,400);
});
test('invalid options and an overfull sheet never return partial placements',()=>{
 const {doc,groups}=fixture([[300,300],[300,300]]);
 for(const options of [{margin:10,gap:5},{margin:10,gap:-1},{margin:NaN,gap:5}])assert.throws(()=>arrangeOnBed(doc,groups,bed,{...options,allowRotation:true}));
});
test('compensated rectangular envelopes keep a requested positive gap without moving source geometry',()=>{
 const {doc,groups}=fixture([[20,20],[20,20]]),original=JSON.stringify(doc);
 const placed=arrangeOnBed(doc,groups,{width:50,height:30},{margin:1,gap:.5,allowRotation:false,padding:()=>.2});const [a,b]=placed.map(g=>groupBounds(doc,[g]));assert.ok(Math.abs(b.minX-a.maxX-.9)<1e-8);assert.ok(Math.abs(a.minX-1.2)<1e-8);assert.equal(JSON.stringify(doc),original);
});
test('offcut arrangement rejects a missing corner and leaves failed input untouched',()=>{
 const stock={width:100,height:100,outline:[{x:0,y:0},{x:100,y:0},{x:100,y:30},{x:30,y:30},{x:30,y:100},{x:0,y:100}]};
 const small=fixture([[20,20]]),before=structuredClone(small.groups);
 const placed=arrangeOnBed(small.doc,small.groups,stock,{margin:5,gap:.5,allowRotation:false});assert.equal(groupBounds(small.doc,placed).minX,5);assert.deepEqual(small.groups,before);
 const large=fixture([[50,50]]),unchanged=structuredClone(large.groups);
 assert.throws(()=>arrangeOnBed(large.doc,large.groups,stock,{margin:5,gap:.5,allowRotation:true}),/stock outline/);assert.deepEqual(large.groups,unchanged);
});

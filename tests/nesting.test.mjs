import test from 'node:test';
import assert from 'node:assert/strict';
import { convexHull, nestOnStock, nestingAllowance } from '../desktop/ui/nesting.mjs';
import { arrangeOnBed } from '../desktop/ui/packing.mjs';
import { groupBounds } from '../desktop/ui/layout.mjs';
import { worldPoint } from '../desktop/ui/project.mjs';
import { containsSegment, containsPoint } from '../desktop/ui/stock.mjs';
const rect=(w,h)=>[{x:0,y:0},{x:w,y:0},{x:w,y:h},{x:0,y:h}];
const circle=r=>Array.from({length:160},(_,i)=>({x:r+r*Math.cos(i*Math.PI/80),y:r+r*Math.sin(i*Math.PI/80)}));
const fixture=paths=>({doc:{paths:paths.map(points=>({points}))},groups:paths.map((_,index)=>({id:'part-'+index,dx:1000,dy:-1000,items:[{index,dx:0,dy:0,matrix:[1,0,0,1]}],repairTolerance:0}))});
const run=(doc,groups,stock,options={})=>{const iterator=nestOnStock(doc,groups,stock,{margin:1,gap:1,step:2,...options});let next;do{next=iterator.next();}while(!next.done);return next.value;};
const points=(doc,g)=>g.items.flatMap(i=>doc.paths[i.index].points.map(p=>worldPoint(p,g,i)));
function segmentDistance(p,a,b){const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy)));return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);}
function minBoundaryDistance(a,b){let min=Infinity;for(const [p,q]of [[a,b],[b,a]])for(const x of p)for(let i=0;i<q.length;i++)min=Math.min(min,segmentDistance(x,q[i],q[(i+1)%q.length]));return min;}

test('shape nesting fits three round parts where rectangular rows cannot fit',()=>{
 const {doc,groups}=fixture([circle(10),circle(10),circle(10)]),before=structuredClone({doc,groups}),stock={width:44,height:42};
 assert.throws(()=>arrangeOnBed(doc,groups,stock,{margin:1,gap:1,allowRotation:false}),/No fit/);
 const result=run(doc,groups,stock),polygons=result.groups.map(g=>points(doc,g));
 for(const [i,p]of polygons.entries())for(const q of polygons.slice(i+1)){assert.ok(minBoundaryDistance(p,q)>=1-1e-7);assert.equal(containsPoint(p[0],q),false);}
 assert.deepEqual({doc,groups},before);assert.deepEqual(run(doc,groups,stock),result);
});
test('search finds the upper arm of an offcut when bottom rows are too narrow',()=>{
 const {doc,groups}=fixture([rect(50,20)]),outline=[{x:0,y:0},{x:25,y:0},{x:25,y:60},{x:100,y:60},{x:100,y:100},{x:0,y:100}],stock={width:100,height:100,x:30,y:40,outline};
 assert.throws(()=>arrangeOnBed(doc,groups,stock,{margin:2,gap:1,allowRotation:false}),/No fit/);
 const result=run(doc,groups,stock,{margin:2}),b=groupBounds(doc,result.groups);assert.ok(b.minY>=102-1e-7);assert.ok(b.minX>=32-1e-7);
 const p=points(doc,result.groups[0]).map(p=>({x:p.x-30,y:p.y-40}));assert.ok(p.every((a,i)=>containsSegment(a,p[(i+1)%p.length],outline)));
});
test('all unselected parts remain stationary obstacles, with kerf clearance on both sides',()=>{
 const {doc,groups}=fixture([rect(20,20),rect(20,20)]);groups[0].dx=10;groups[0].dy=20;
 const original=structuredClone(groups),stock={x:10,y:20,width:60,height:30},result=run(doc,[groups[1]],stock,{obstacles:[groups[0]],padding:()=>.2});
 const a=groupBounds(doc,[groups[0]]),b=groupBounds(doc,result.groups);assert.ok(b.minX>=a.maxX+1.4-1e-7);assert.deepEqual(groups,original);
 assert.throws(()=>arrangeOnBed(doc,[groups[1]],stock,{margin:1,gap:1,allowRotation:false,obstacles:[groups[0]],padding:()=>.2}),/stationary/);
});
test('rotation is optional and preserves dimensions and grouped holes',()=>{
 const {doc,groups}=fixture([rect(35,20),rect(3,3)]);groups[0].items.push({index:1,dx:5,dy:5,matrix:[1,0,0,1]});groups.pop();const original=structuredClone({doc,groups});
 assert.throws(()=>run(doc,groups,{width:24,height:40}),/No complete fit/);
 const result=run(doc,groups,{width:24,height:40},{allowRotation:true});const b=groupBounds(doc,result.groups);assert.equal(b.maxX-b.minX,20);assert.equal(b.maxY-b.minY,35);assert.equal(result.groups[0].items.length,2);assert.deepEqual({doc,groups},original);
});
test('convex envelopes reserve concave recesses and interior holes',()=>{
 const {doc,groups}=fixture([rect(30,30),rect(10,10)]);groups[0].dx=1;groups[0].dy=1;
 assert.throws(()=>run(doc,[groups[1]],{width:32,height:32},{obstacles:[groups[0]]}),/No complete fit/);
 const hull=convexHull([{x:0,y:0},{x:20,y:0},{x:20,y:5},{x:5,y:5},{x:5,y:20},{x:0,y:20}]);assert.equal(containsPoint({x:10,y:10},hull),true);
});
test('oversized, invalid and bounded-out searches are atomic and report their limit',()=>{
 const {doc,groups}=fixture([rect(50,50)]),before=structuredClone(groups);
 for(const options of [{margin:NaN},{gap:-1},{step:0},{maxWork:0},{maxCandidates:0}])assert.throws(()=>run(doc,groups,{width:100,height:100},options));
 assert.throws(()=>run(doc,groups,{width:40,height:40}),/No complete fit/);assert.deepEqual(groups,before);
});
test('a valid full result survives budget exhaustion in a later search order',()=>{
 const {doc,groups}=fixture([rect(5,5)]),result=run(doc,groups,{width:10,height:10},{maxCandidates:1});assert.equal(result.report.limited,true);assert.equal(result.groups.length,1);
});
test('narrow paths, existing affine transforms and distant stock remain finite',()=>{
 const {doc,groups}=fixture([[{x:0,y:0},{x:10,y:0}],rect(3,5)]);groups[1].items[0].matrix=[-2,0,0,3];
 const result=run(doc,groups,{x:-10000,y:20000,width:60,height:60},{allowRotation:true});
 for(const g of result.groups){const b=groupBounds(doc,[g]);assert.ok(b.minX>=-9999-1e-6&&b.minY>=20001-1e-6);assert.ok(Object.values(b).every(Number.isFinite));}
});
test('allowance covers full kerf width, endpoint repair and transformed curve tolerance',()=>{
 const {groups}=fixture([rect(5,5)]);groups[0].repairTolerance=.1;groups[0].items[0].matrix=[2,0,0,3];assert.ok(Math.abs(nestingAllowance(groups[0],{kind:'cut',kerf:-.4})-(.5+.01*Math.sqrt(13)))<1e-10);
});

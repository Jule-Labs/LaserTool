import test from 'node:test';
import assert from 'node:assert/strict';
import { upgradeV1, upgradeV2, validateProject, validatePreset, scaleGroups, rotateGroups, worldPoint } from '../desktop/ui/project.mjs';
import { groupBounds } from '../desktop/ui/layout.mjs';
const doc={paths:[{layer:'Cut',points:[{x:10,y:20},{x:30,y:20},{x:30,y:30}]},{layer:'Score',points:[{x:15,y:22},{x:25,y:22}]}]};
const legacy={groups:[{dx:100,dy:200,items:[{index:0,dx:1,dy:2},{index:1,dx:3,dy:4}]}]};
const project=()=>upgradeV1(structuredClone(legacy),doc);
test('v1 migration retains source layer identities and exact placed coordinates',()=>{
 const p=project();assert.equal(p.version,5);assert.deepEqual(p.layers.map(l=>l.name),['Cut','Score']);assert.equal(p.groups.length,2);
 assert.deepEqual(worldPoint(doc.paths[0].points[0],p.groups[0],p.groups[0].items[0]),{x:111,y:222});
 assert.equal(p.layers[0].operation.speed,null);assert.equal(p.layers[0].operation.power,null);
});
test('rotation around selection centre preserves centre and lengths; inverse restores coordinates',()=>{
 const p=project(),g=p.groups[0],before=groupBounds(doc,[g]);const center={x:(before.minX+before.maxX)/2,y:(before.minY+before.maxY)/2};
 rotateGroups([g],90,center);const after=groupBounds(doc,[g]);assert.equal(after.maxX-after.minX,10);assert.equal(after.maxY-after.minY,20);
 assert.deepEqual({x:(after.minX+after.maxX)/2,y:(after.minY+after.maxY)/2},center);
 rotateGroups([g],-90,center);assert.deepEqual(groupBounds(doc,[g]),before);assert.equal(g.items[0].matrix[0],1);
 rotateGroups([g],37,center);rotateGroups([g],-37,center);assert.ok(Math.abs(groupBounds(doc,[g]).minX-before.minX)<1e-10);
});
test('copies and deletions are explicit instances, including a valid empty project',()=>{
 const p=project();p.groups.push({...structuredClone(p.groups[0]),id:'copy',dx:130});assert.equal(validateProject(p,doc).groups.length,3);
 p.groups=[];assert.deepEqual(validateProject(p,doc).groups,[]);
});
test('invalid layer settings and references fail atomically at the persistence boundary',()=>{
 for(const change of [p=>p.layers[0].operation.speed=0,p=>p.layers[0].operation.power=101,p=>p.layers[0].operation.passes=1.5,p=>p.layers[0].visible='yes',p=>p.layers[0].id=p.layers[1].id,p=>p.groups[0].items[0].matrix=[0,0,0,0],p=>p.groups[0].items[0].dx=NaN,p=>p.groups[0].items[0].index=3,p=>p.groups[0].layerId='missing',p=>p.groups[0].name=' ']){const p=project();change(p);assert.throws(()=>validateProject(p,doc));}
});

test('v2 migration and affine scale/reflection preserve source coordinates and inverse transforms',()=>{
 const p=project();p.version=2;for(const g of p.groups){delete g.repairTolerance;for(const i of g.items){delete i.matrix;i.angle=37;}}
 const old=structuredClone(p),converted=upgradeV2(p,doc);assert.deepEqual(p,old);
 const g=converted.groups[0],i=g.items[0],before=worldPoint(doc.paths[0].points[0],g,i),center={x:100,y:200};
 assert.deepEqual(before,worldPoint(doc.paths[0].points[0],old.groups[0],old.groups[0].items[0]));
 scaleGroups([g],-2,3,center);const after=worldPoint(doc.paths[0].points[0],g,i);assert.ok(Math.abs(after.x-(100-2*(before.x-100)))<1e-10);assert.ok(Math.abs(after.y-(200+3*(before.y-200)))<1e-10);
 scaleGroups([g],-.5,1/3,center);const restored=worldPoint(doc.paths[0].points[0],g,i);assert.ok(Math.hypot(restored.x-before.x,restored.y-before.y)<1e-10);
 assert.deepEqual(validateProject(JSON.parse(JSON.stringify(converted)),doc),converted);
});
test('material presets validate settings and detach their copied operation',()=>{
 const p=project(),preset={id:'plywood',name:'Test',material:'Plywood',thickness:3,machineId:'falcon2-40w-study',notes:'User evidence pending',tested:false,testedOn:null,operation:p.layers[0].operation};
 const copy=validatePreset(preset);p.layers[0].operation.speed=1200;assert.equal(copy.operation.speed,null);
 for(const change of [p=>p.machineId='unknown',p=>p.tested=true,p=>p.operation.kerf=10,p=>p.operation.interval=0,p=>p.thickness=-1]){const invalid=structuredClone(preset);change(invalid);assert.throws(()=>validatePreset(invalid));}
});
test('v3 migration preserves placement and kerf while new workflow fields are explicit',()=>{
 const p=project();p.version=3;delete p.stock;for(const l of p.layers)for(const k of ['airAssist','order','outlineSpeed','outlinePower','outlinePasses'])delete l.operation[k];p.layers[0].operation.kerf=.2;
 const result=validateProject(p,doc);assert.equal(result.version,5);assert.deepEqual(result.placement,p.placement);assert.equal(result.stock.enabled,false);assert.equal(result.layers[0].operation.kerf,.2);assert.equal(result.layers[0].operation.airAssist,false);
});

import { setCut, sideOf, cutHint } from '../desktop/ui/kerf.mjs';
test('cut side survives studies, including signed legacy widths and mode changes',()=>{
 const p=project(),op=p.layers[0].operation;
 op.kind='cut';
 for(const side of ['auto','reverse','inside','outside']){
  setCut(op,side,.2,true);
  const loaded=validateProject(p,doc).layers[0].operation;
  assert.equal(sideOf(loaded),side);
  assert.equal(loaded.kerf,side==='reverse'?-.2:.2);
  assert.equal(loaded.reverseCut,true);
  assert.match(cutHint(side,.2),/0\.1 mm/);
 }
 op.kind='score';
 assert.throws(()=>validateProject(p,doc));
 setCut(op,'inside',.2,true);
 assert.equal(op.kerf,0);
 assert.ok(!op.reverseCut&&!op.kerfSide);
 op.kind='cut';
 for(const bad of [{kerfSide:'left',kerf:.1},{kerfSide:'inside',kerf:-1},{reverseCut:'false'}])
  assert.throws(()=>validateProject({...p,layers:[{...p.layers[0],operation:{...op,...bad}},p.layers[1]]},doc));
});

test('tab settings are cut-only and cleared when switching to engraving',()=>{
 const p=project(),op=p.layers[0].operation;
 op.kind='cut';
 op.tabs={count:3,width:.5};
 assert.deepEqual(validateProject(p,doc).layers[0].operation.tabs,op.tabs);
 for(const bad of [{count:2.5,width:1},{count:1,width:0},{count:1,width:NaN},null]){
   op.tabs=bad;assert.throws(()=>validateProject(p,doc));
 }
 op.tabs={count:2,width:1};op.kind='score';
 assert.throws(()=>validateProject(p,doc));
 setCut(op,'auto',0,false);assert.equal(op.tabs,undefined);
});

import {snapshotRecipe,compareRecipe,applyRecipe} from '../desktop/ui/variants.mjs'
test('Named process variants round-trip independently of artwork and inclusion',()=>{
 const original=project()
 original.repeat={count:3,seconds:4,air:true}
 original.layers[0].operation.speed=1200
 original.variants=[snapshotRecipe(original,'Thin')]
 const next=validateProject(JSON.parse(JSON.stringify(original)),doc)
 next.layers[0].operation.speed=2000
 next.groups[0].dx=75
 next.layers[0].include=false
 delete next.repeat
 const v=next.variants[0]
 assert.equal(compareRecipe(next,v).length,2)
 applyRecipe(next,v)
 assert.equal(next.repeat.seconds,4)
 assert.equal(next.layers[0].operation.speed,1200)
 assert.equal(next.groups[0].dx,75)
 assert.equal(next.layers[0].include,false)
 assert.throws(()=>snapshotRecipe(next,'thin'))
 next.layers.reverse()
 assert.throws(()=>applyRecipe(next,v),/identities/)
 v.layers[0].operation.speed=-1
 assert.throws(()=>validateProject(next,doc))
})

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decodeDAT,encodeDAT,asSVG} from '../desktop/miyachi.mjs';
import {newProject,validateProject} from '../desktop/ui/project.mjs';
import {fields,settings} from '../desktop/ui/miyachi-fields.mjs';
import {trajectory,plan,fromWorkshop} from '../desktop/ui/miyachi-plan.mjs';
const sample=readFileSync(new URL('./fixtures/miyachi-offline.dat',import.meta.url));
const doc={paths:[0,1].map(i=>({layer:'Layer '+i,closed:i===0,points:[{x:0,y:i},{x:1,y:i},{x:1,y:i+2}]}))};
const project=()=>newProject(doc,{groups:[{dx:2,dy:3,items:[0,1].map(index=>({index,dx:0,dy:0}))}]});
test('independent Fieldmark fixture and bounded SVG conversion',()=>{
 const d=decodeDAT(sample);assert.equal(d.bounds.width,72);assert.equal(d.bounds.count,268);
 assert.equal(asSVG(d).match(/<path /g).length,33);
});
test('fails closed on truncated, overlapping and unknown records',()=>{
 for(let n=0;n<sample.length;n+=23)assert.throws(()=>decodeDAT(sample.subarray(0,n)));
 for(const i of [0,2,4,8,12,16,20,224,226,230,234,238,342]){
  const b=Buffer.from(sample);b.writeInt32LE(-1,i);assert.throws(()=>decodeDAT(b));
 }
 assert.throws(()=>decodeDAT(Buffer.concat([sample,Buffer.alloc(1)])));
});
test('transforms, closure, layer exclusion and centering',()=>{
 const l=project();l.layers[1].include=false;l.groups[0].items[0].matrix=[0,1,-1,0];
 const d=decodeDAT(encodeDAT(doc,l));assert.equal(d.objects.length,1);
 assert.deepEqual(d.objects[0].lines[0],[[1,-.5],[1,.5],[-1,.5],[1,-.5]]);
});
test('all supported scalar fields and eight pens survive study reload, settings are separated',()=>{
 const l=project();l.miyachi={};l.layers[0].miyachi={};
 for(const [section,schema] of Object.entries(fields))for(const [name,type] of Object.entries(schema)){
  const target=['Job','Lens','Laser'].includes(section)?l:l.layers[0];
  for(let i=0;i<(section==='Profiles'?8:1);i++){
   const k=section+'.'+name+(section==='Profiles'?'.'+i:'');
   target.miyachi[k]=type==='bool'?false:type==='utf16le'?'Text Ω':type.startsWith('float')?i+.25:i;
  }
 }
 const saved=validateProject(JSON.parse(JSON.stringify(l)),doc);
 assert.deepEqual(saved,l);
 const d=decodeDAT(encodeDAT(doc,saved));assert.deepEqual(d.objects[0].values,l.layers[0].miyachi);
 assert.deepEqual(d.job,Object.fromEntries(Object.entries(l.miyachi).filter(([k])=>k.startsWith('Job.'))));
});
test('invalid field types and slots blocked',()=>{
 for(const bad of [{'Profiles.MarkSpeed.8':1},{'Profiles.JumpDelay.0':2.3},{'Object.InternalEnable':true},{'Profiles.LaserPower.1':1e70},{'Lens.FocalLength':3}])assert.throws(()=>settings(bad,false));
});
test('blank travel and frame return to start',()=>{
 const lines=[[[0,0],[1,0]],[[3,0],[3,1]]];
 const t=trajectory(lines);assert.equal(t.sample(.5).skip,true);assert.equal(t.sample(1).y,1);
 const f=trajectory(lines,true);assert.deepEqual(f.sample(1),f.sample(0));assert.equal(f.total,8);
});
test('workshop excludes travel and preserves repeated passes',()=>{
 const l=project(),p={powered:true,layerId:l.layers[0].id,points:doc.paths[0].points};
 const result={rehearsalAllowed:true,paths:[p,{...p,kind:'travel'},p]};
 assert.equal(decodeDAT(encodeDAT(doc,l,result)).objects[0].lines.length,2);
 assert.throws(()=>fromWorkshop({...result,rehearsalAllowed:false},l));
 l.layers.forEach(layer=>layer.include=false);assert.throws(()=>plan(doc,l));
});
test('DAT checks centred geometry against selected field',()=>{
 const l=project();
 assert.throws(()=>encodeDAT(doc,l,null,{width:5,height:1}),/machine field/);
 assert.ok(encodeDAT(doc,l,null,{width:1,height:3}).length);
});

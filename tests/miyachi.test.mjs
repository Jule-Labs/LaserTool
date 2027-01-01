import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decodeDAT,encodeDAT,asSVG} from '../desktop/miyachi.mjs';
import {newProject,validateProject} from '../desktop/ui/project.mjs';
import {fields,settings} from '../desktop/ui/miyachi-fields.mjs';
import {trajectory,plan,fromWorkshop} from '../desktop/ui/miyachi-plan.mjs';
import {readContainer,writeContainer} from '../desktop/dat-container.mjs';
import {inspectDAT} from '../desktop/dat-report.mjs';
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
   target.miyachi[k]=k==='Job.BackgroundColor'?'#123ABC':type==='bool'?false:type==='utf16le'?'Text Ω':type.startsWith('float')?i+.25:i;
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

test('LEC-1 vector exports use the observed scalar widths in both modes',()=>{
 for(const managed of [false,true]){
  const l=project();
  l.miyachi={'Job.BackgroundColor':'invalid'};
  assert.throws(()=>encodeDAT(doc,l,null,null,{managed}),/#RRGGBB/);
  l.miyachi={'Job.BackgroundColor':'#123ABC'};
  l.layers[0].miyachi={'Profiles.PowerReset.0':true,'Profiles.UseVariablePolydelay.7':false};
  const data=encodeDAT(doc,l,null,null,{managed});
  const container=readContainer(data);
  const [job,...entities]=container.records;
  assert.equal(job.type,'LECJob');
  assert.equal(job.properties.find(p=>p.key==='BackgroundColor').bytes.length,4);
  for(const record of entities){
   assert.equal(record.type,'LECVector');
   const field=k=>record.properties.find(p=>p.key===k).bytes;
   for(const k of ['UsePens','MarkOutline','MarkFill','InternalEnable','ExternalEnable'])
    assert.deepEqual(field(k),Buffer.of(0));
   assert.equal(field('AffineTransformArray').length,48);
   const coords=field('NativeOutlineList');
   assert.deepEqual([0,1,2,3,4].map(i=>coords.readFloatLE(i*12)),[32,33,34,35,0]);
  }
  const flags=entities[0].properties.filter(p=>['PowerReset','UseVariablePolydelay'].includes(p.key));
  assert.equal(flags.length,managed?16:2);
  for(const p of flags)assert.equal(p.bytes.readUInt32LE(),Number(p.key==='PowerReset'&&p.slot===0));
  assert.equal(decodeDAT(data).objects[0].values['Profiles.PowerReset.0'],true);
  assert.equal(decodeDAT(data).job['Job.BackgroundColor'],'#123ABC');
  flags[0].bytes.writeUInt32LE(256);
  assert.throws(()=>decodeDAT(writeContainer(container)),/Invalid boolean/);
 }
});
test('legacy polyline preview stays readable and inspection explains the skipped type',()=>{
 assert.match(inspectDAT(sample,'old.dat').warnings.join(' '),/LECPolyline/);
 const l=project();
 l.layers[0].miyachi={'Profiles.PowerReset.0':true};
 const model=readContainer(encodeDAT(doc,l));
 model.records[0].type='LanmarkControls.LECJob';
 model.records[1].properties.find(p=>p.key==='PowerReset').bytes=Buffer.of(1);
 assert.equal(decodeDAT(writeContainer(model)).objects[0].values['Profiles.PowerReset.0'],true);
});

test('DAT profile defaults keep power at zero and reject nonpositive speed overrides',()=>{
 for(const managed of [false,true]){
  const l=project();
  l.layers[0].miyachi={'Profiles.MarkSpeed.1':12,'Profiles.JumpSpeed.0':36,'Profiles.LaserPower.6':4};
  const data=encodeDAT(doc,l,null,null,{managed});
  const [a,b]=decodeDAT(data).objects;
  for(let i=0;i<8;i++){
   assert.equal(a.values['Profiles.LaserPower.'+i],i===6?4:0);
   assert.equal(b.values['Profiles.LaserPower.'+i],0);
  }
  assert.equal(a.values['Profiles.MarkSpeed.1'],12);
  assert.equal(a.values['Profiles.JumpSpeed.0'],36);
  assert.equal(b.values['Profiles.MarkSpeed.0'],managed?150:undefined);
  assert.equal(b.values['Profiles.JumpSpeed.0'],managed?500:undefined);
  assert.equal(Object.keys(l.layers[0].miyachi).length,3);
  for(const key of ['MarkSpeed','JumpSpeed'])for(const v of [0,-1]){
   l.layers[0].miyachi={['Profiles.'+key+'.0']:v};
   assert.throws(()=>encodeDAT(doc,l,null,null,{managed}),/must be positive/);
  }
 }
});

import {fitStroke} from '../desktop/stroke-fit.mjs';
test('stroke fitting pins tiny corners, reversals, extrema, stationary lines and closure',()=>{
 const path=[[0,0],[0,0],[1,0],[2,0],[2,.01],[2,0],[3,0],[0,0]];
 assert.equal(fitStroke(path,0),path);
 assert.deepEqual(fitStroke(path,.1),[[0,0],[2,0],[2,.01],[2,0],[3,0],[0,0]]);
 assert.deepEqual(fitStroke([[0,0],[0,0],[0,0]],.1),[[0,0],[0,0],[0,0]]);
 for(const t of [-1,.11,NaN,null])assert.throws(()=>fitStroke(path,t));
});
test('both writers preserve stroke count and bound sampled circle deviation',()=>{
 const points=Array.from({length:720},(_,i)=>({x:10*Math.cos(i*Math.PI/360),y:10*Math.sin(i*Math.PI/360)}));
 const source={paths:[{layer:'Ring',closed:true,points},{layer:'Ring',closed:false,points:points.slice(0,51)}]};
 const layout=newProject(source,{groups:[{dx:0,dy:0,items:[0,1].map(index=>({index,dx:0,dy:0}))}]});
 for(const managed of [false,true])for(const connected of [false,true]){
   const [ring,arc]=decodeDAT(encodeDAT(source,layout,null,null,{managed,connected,toleranceMM:.01})).objects[0].lines;
   assert.deepEqual(ring[0],ring.at(-1));
   assert.notDeepEqual(arc[0],arc.at(-1));
   assert.ok(ring.length<200 && ring.length>60);
   for(let i=1;i<ring.length;i++){
     const [a,b]=ring[i-1], [c,d]=ring[i];
     assert.ok(10-Math.hypot((a+c)/2,(b+d)/2)<=.01001);
   }
 }
 assert.throws(()=>encodeDAT(source,layout,null,{width:19.99,height:20},{toleranceMM:.1}),/exceeds/);
});

test('native combined fills preserve workshop ordering and never enable marking',()=>{
 const l=project(),id=l.layers[0].id;
 const make=kinds=>({rehearsalAllowed:true,paths:kinds.map((kind,i)=>({kind,layerId:id,powered:true,points:[{x:0,y:i},{x:2,y:i}]}))});
 const options={managed:true,nativeFill:true,connected:true};
 for(const kinds of [['fill','fill','line'],['line','fill','fill']]){
   const result=make(kinds);
   const data=encodeDAT(doc,l,result,null,options);
   const props=readContainer(data).records[1].properties;
   assert.ok(props.some(p=>p.key==='NativeFillList'));
   for(const flag of ['MarkFill','MarkOutline','InternalEnable','ExternalEnable'])
     assert.deepEqual(props.find(p=>p.key===flag).bytes,Buffer.of(0));
   assert.deepEqual(decodeDAT(data,options).objects[0].lines,decodeDAT(encodeDAT(doc,l,result)).objects[0].lines);
   assert.equal(decodeDAT(data).objects[0].lines.length,1);
 }
 assert.throws(()=>encodeDAT(doc,l,make(['fill','line','fill']),null,options),/Interleaved/);
 assert.throws(()=>encodeDAT(doc,l,make(['fill','line']),null,{nativeFill:true}),/managed/);
 l.layers[0].miyachi={'Object.MarkFillFirst':false};
 assert.throws(()=>encodeDAT(doc,l,make(['fill','line']),null,options),/conflicts/);
});

import {exchangePen} from '../desktop/ui/miyachi-fields.mjs';
test('slot exchange is reversible without merging missing and explicit zero settings',()=>{
 const original={'Profiles.MarkDelay.0':42,'Profiles.MarkSpeed.3':175,'Profiles.LaserPower.3':0,'Object.NumPasses':2};
 const swapped=exchangePen(original,3);
 assert.deepEqual(swapped,{'Profiles.MarkDelay.3':42,'Profiles.MarkSpeed.0':175,'Profiles.LaserPower.0':0,'Object.NumPasses':2});
 assert.deepEqual(exchangePen(swapped,3),original);
 assert.throws(()=>exchangePen(original,8));
});

test('avoid undefined firmware speed arithmetic while preserving imports',()=>{
 for(const managed of [true,false])for(const field of ['MarkSpeed','JumpSpeed'])for(const v of [0,-5]){
  const l=project();l.layers[0].miyachi={['Profiles.'+field+'.0']:v};
  assert.throws(()=>encodeDAT(doc,l,null,null,{managed}),/positive or unset/);
 }
});

import {fromRecords} from '../desktop/dat-container.mjs';
import {inspector as datInspector} from '../desktop/dat-lab.mjs';
test('font guide records are excluded from geometry, with optional native hatching',()=>{
 const triples=rows=>{
  const b=Buffer.alloc(12*rows.length);
  rows.flat().forEach((v,i)=>b.writeFloatLE(v,i*4));
  return b;
 };
 const model=fromRecords([
   ['LanmarkControls.LECJob',[['PortNum',Buffer.alloc(4)]]],
   ['LanmarkControls.MarkerLib.NET.LECFont',[
     ['StringValue',Buffer.from('Example','utf16le')],['MarkOutline',Buffer.of(1)],
     ['NativeOutlineList',triples([[39,0,0],[35,0,6000],[33,0,0],[37,0,-2000],[13,0,0],
       [0,0,0],[4,2000,0],[6,0,1000],[14,0,0],[36,3000,6000],[34,3000,0],[38,3000,-2000],[40,0,0]])],
     ['NativeFillList',triples([[13,0,0],[0,200,100],[3,500,100],[14,0,0]])]
   ]]
 ]);
 model.records[0].reservedEntry=true;
 const b=writeContainer(model),lab=datInspector();
 assert.equal(lab.load('a','glyph.dat',b).a.markingFlags,true);
 assert.equal(lab.run({mode:'rows',index:1})[0].a.value,'"Example"');
 assert.deepEqual(lab.run({mode:'detail',index:1,prop:2}).span,{width:2000,height:1000});
 assert.equal(decodeDAT(b).objects[0].lines.length,1);
 assert.equal(decodeDAT(b,{nativeFill:true}).objects[0].lines.length,2);
 assert.equal(decodeDAT(b).bounds.height,1);
 model.records[1].type='LECVector';
 assert.throws(()=>decodeDAT(writeContainer(model)));
});

import {parallelHatch,lensHint,displayRange,slotLabel} from '../desktop/ui/winlase-profile.mjs';
test('WinLase bits × 100 and KFactor conversions are independent',()=>{
 const bounds={left:-5,right:5,bottom:-5,top:5};
 assert.equal(displayRange(bounds,1000),'X -50 … 50 · Y -50 … 50');
 assert.equal(lensHint('MarkSpeed',150,500),'300.000 mm/s');
 assert.equal(lensHint('MarkSpeed',150,null),'');
 assert.equal(lensHint('MarkFillSpacing',75,500),'0.1500 mm');
 assert.equal(slotLabel(3,2),'Pass 3 · slot 2');
 assert.equal(slotLabel(1,0),'All passes · 0');
});
test('parallel fill transfer is explicit, scoped and preserves operation power and speed',()=>{
 const layer={operation:{kind:'fill-line',power:3,speed:120,scanAngle:45,order:'fill-first',interval:.3},
   miyachi:{'Object.MarkFillSpacing':75,'Object.MarkFillSlope1':0,'Object.MarkFillFirst':false,'Object.MarkFillStyle':0}};
 assert.deepEqual(parallelHatch(layer,500),{...layer.operation,interval:.15,scanAngle:0,order:'outline-first'});
 assert.equal(layer.operation.interval,.3);
 assert.throws(()=>parallelHatch(layer,0));
 assert.throws(()=>parallelHatch({...layer,operation:{kind:'cut'}},500));
 layer.miyachi['Object.MarkFillStyle']=1;
 assert.throws(()=>parallelHatch(layer,500));
});

test('WinLase mode and profile slots round-trip through both disabled writers',()=>{
 for(const managed of [true,false]){
  const l=project();
  for(const mode of [0,1,2,3,4]){
   const values={'Object.MarkPassMode':mode,'Object.NumPasses':mode===1?7:1,
    'Profiles.MarkSpeed.0':151,'Profiles.MarkSpeed.1':mode===2?162:152,'Profiles.MarkSpeed.2':153,'Profiles.MarkSpeed.3':154,
    'Profiles.PolyDelay.1':31,'Profiles.LaserPower.1':12,'Profiles.LaserOn.1':121,
    'Profiles.T1Frequency.1':6,'Profiles.T2PulseWidth.1':80,'Profiles.WobbleFrequency.1':2,'Profiles.PowerReset.1':true,
    'Object.MarkFillStyle':0,'Object.MarkFillFirst':false,'Object.MarkFillSpacing':75};
   l.layers[0].miyachi=values;
   const data=encodeDAT(doc,l,null,null,{managed});
   const read=decodeDAT(data).objects[0].values;
   for(const [key,value] of Object.entries(values))assert.equal(read[key],value);
   for(const key of ['InternalEnable','ExternalEnable','MarkOutline','MarkFill'])
     assert.equal(readContainer(data).records[1].properties.find(p=>p.key===key).bytes[0],0);
  }
  for(const mode of [2,3,4]){
   const old={'Object.MarkPassMode':mode,'Object.NumPasses':mode};
   l.layers[0].miyachi=old;
   const obj=decodeDAT(encodeDAT(doc,l,null,null,{managed})).objects[0].values;
   assert.equal(obj['Object.NumPasses'],1);
   assert.equal(obj['Object.MarkPassMode'],mode);
   assert.equal(old['Object.NumPasses'],mode);
  }
  for(const count of [0,32768]){
   l.layers[0].miyachi={'Object.MarkPassMode':1,'Object.NumPasses':count};
   assert.throws(()=>encodeDAT(doc,l,null,null,{managed}),/passes/);
  }
 }
});

import {hatchStats} from '../desktop/dat-hatch.mjs';
test('both inspection reports measure actual hatch directions independent of style metadata',()=>{
 const l=project(),id=l.layers[0].id;
 const paths=[[[0,0],[2,0]],[[2,1],[0,1]],[[0,2],[0,4]],[[0,0],[2,2]]]
   .map((pairs,i)=>({kind:i===3?'line':'fill',layerId:id,powered:true,points:pairs.map(([x,y])=>({x,y}))}));
 const data=encodeDAT(doc,l,{paths,rehearsalAllowed:true},null,{managed:true,nativeFill:true});
 const prop=inspectDAT(data,'test.dat').records[1].properties.find(p=>p.key==='NativeFillList');
 const lab=datInspector();lab.load('a','test.dat',data);
 const [entry]=JSON.parse(lab.run({mode:'report'})).rawHatches;
 const expected={strokes:3,rawMarkLength:6000,rawBetweenStrokeTravel:2000,adjacentReversals:1,directionCount:3,
   directions:[0,180,90].map(degrees=>({degrees,strokes:1}))};
 assert.deepEqual(prop.vectors.hatch,expected);
 assert.deepEqual(entry,{side:'a',index:1,prop:2,...expected});
 const b=Buffer.from(data.subarray(prop.offset+48,prop.offset+prop.size));
 for(const invalid of [b.subarray(1),Buffer.alloc(24)])assert.equal(hatchStats(invalid),undefined);
 b.writeFloatLE(4,12);assert.equal(hatchStats(b),undefined);
 b.writeFloatLE(3,12);b.writeFloatLE(NaN,4);assert.equal(hatchStats(b),undefined);
});

import {profileNotes} from '../desktop/ui/winlase-profile.mjs';
test('profile advice keeps jump and wobble values scoped to the selected slot',()=>{
 const v={'Profiles.WobbleFrequency.0':250,'Profiles.WobbleAmplitude.1':40,
   'Profiles.VariJumpLength.1':500,'Profiles.VariJumpDelay.1':37};
 assert.match(profileNotes(v),/Frequency alone/);
 assert.match(profileNotes(v,1),/without a waveform.*over 500 bits use 37 µs/);
 assert.equal(profileNotes(v,2),'');
 assert.equal(lensHint('WobbleAmplitude',40,500),'0.0800 mm');
});

import {generateHatch} from '../desktop/dat-generate-hatch.mjs';
test('scanner hatch styles, edge clearance, holes and limits',()=>{
 const box=(a,b)=>[[a,a],[b,a],[b,b],[a,b],[a,a]];
 const options={'Object.MarkFillStyle':0,'Object.MarkFillSpacing':500};
 const hatch=(lines,opts={})=>generateHatch(lines,{...options,...opts},1000);
 assert.deepEqual(hatch([box(-1,1)],{'Object.FillLineGrowth':25})[0],[[-.975,.999],[.975,.999]]);
 const holed=hatch([box(-1,1),box(-.4,.4)]);
 assert.deepEqual(holed.slice(2,4),[[[-1,-.001],[-.4,-.001]],[[.4,-.001],[1,-.001]]]);
 const ring=Array.from({length:100},(_,i)=>[5*Math.cos(i*Math.PI/50),5*Math.sin(i*Math.PI/50)]);
 ring.push(ring[0]);
 assert.equal(hatch([ring]).length,20);
 assert.equal(hatch([ring],{'Object.MarkFillStyle':1}).length,40);
 const bidi=hatch([ring],{'Object.MarkFillStyle':2});
 assert.ok(bidi.every((l,i)=>(l[1][0]>l[0][0])===(i%2===0)));
 const angled=hatch([ring],{'Object.MarkFillStyle':1,'Object.MarkFillSlope1':30,'Object.MarkFillSlope2':-60,'Object.FillLineGrowth':25});
 assert.equal(angled.length,38);
 assert.ok(Math.abs(angled[0][0][0]+4.08539)<.00001);
 assert.throws(()=>hatch([ring.slice(1)]),/closed/);
 assert.throws(()=>hatch([box(-20,20)],{'Object.MarkFillSpacing':1}),/Too many/);
 assert.throws(()=>hatch([box(-1,1)],{'Object.MarkFillSlope1':91}),/degrees/);
 assert.throws(()=>hatch([box(-1,1),box(-.4,.4)],{'Object.FillGapTolerance':801}),/bridge/);
});
test('native hatch source builds disabled arrays in either order without mutating the drawing',()=>{
 const source={paths:[{layer:'Square',closed:true,points:[{x:0,y:0},{x:2,y:0},{x:2,y:2},{x:0,y:2}]}]};
 const layout=newProject(source,{groups:[{dx:0,dy:0,items:[{index:0,dx:0,dy:0}]}]});
 const opts={managed:true,nativeFill:true,generateHatch:true};
 for(const first of [true,false]){
   layout.layers[0].miyachi={'Object.MarkFillFirst':first,'Object.MarkFillStyle':1,'Object.MarkFillSpacing':500};
   const before=structuredClone(layout);
   const b=encodeDAT(source,layout,null,null,opts);
   assert.deepEqual(layout,before);
   const {lines,values}=decodeDAT(b,opts).objects[0];
   assert.equal(values['Object.MarkFillSlope2'],90);
   assert.equal(values['Object.MarkFillNumPasses'],1);
   assert.equal(lines.length,9);
   assert.equal(lines[first?8:0].length,5);
   const props=readContainer(b).records[1].properties;
   for(const flag of ['MarkFill','MarkOutline','InternalEnable','ExternalEnable'])
     assert.deepEqual(props.find(p=>p.key===flag).bytes,Buffer.of(0));
   assert.equal(decodeDAT(encodeDAT(source,layout),opts).objects[0].lines.length,1);
 }
 assert.throws(()=>encodeDAT(source,layout,null,null,{...opts,managed:false}),/managed/);
});

import {compareReference} from '../desktop/lec-compare.mjs';
test('reference comparison requires one readable object and separates raw numbers from missing evidence',()=>{
 const l=project();l.layers[1].include=false;
 l.layers[0].miyachi={'Profiles.LaserPower.0':50};
 const data=encodeDAT(doc,l);
 const report={format:'LaserTool LEC inspection',schema:1,objectCount:1,objects:[{index:0,size:[1000,2000],profiles:[{slot:0,values:{laserPower:0}},{slot:0,list:1,values:{laserPower:13}}]}]};
 const lines=compareReference(report,data);
 assert.ok(lines.includes('Width  1000 → 1000'));
 assert.ok(lines.includes('LaserPower  0 → 50  ≠'));
 assert.equal(lines.filter(x=>x.startsWith('LaserPower')).length,1);
 assert.ok(lines.includes('Mark mode  ? → ?'));
 assert.throws(()=>compareReference(report,data.subarray(0,100)));
 assert.throws(()=>compareReference(report,encodeDAT(doc,project())));
 assert.throws(()=>compareReference({...report,objectCount:2},data));
});

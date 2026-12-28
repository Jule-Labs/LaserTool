const test=require('node:test');
const assert=require('node:assert/strict');
const {captureSelection,pasteSelection}=require('../desktop/clipboard.cjs');
const parse=async sources=>({paths:sources.flatMap(s=>Array.from({length:Number(s.text)},()=>({layer:'0',points:[{x:0,y:0},{x:10,y:0},{x:10,y:10}]}))),warnings:[]});
async function fixture(){
  const {newProject}=await import('../desktop/ui/project.mjs');
  const sources=[{name:'a.svg',format:'svg',text:'2'},{name:'b.dxf',format:'dxf',text:'1'}],doc=await parse(sources);
  const layout=newProject(doc,{groups:[{dx:4,dy:7,items:[{index:0,dx:0,dy:0},{index:1,dx:0,dy:0}]},{dx:40,dy:50,items:[{index:2,dx:0,dy:0}]}]});
  layout.layers[0].operation.speed=1234;layout.layers[0].operation.power=12;layout.stock.width=250;
  return {active:{sources,doc},layout};
}
test('copy is a detached snapshot; paste retains transforms and settings with distinct IDs and cascading offsets',async()=>{
  const {active,layout}=await fixture(),before=structuredClone(layout);
  const captured=await captureSelection(active,{layout,selected:[0]});assert.equal(captured.count,1);assert.deepEqual(layout,before);
  const result=await pasteSelection(captured.text,active,layout,parse);
  assert.equal(result.sources.length,2);assert.deepEqual(result.layout.groups.slice(0,2),before.groups);
  assert.equal(result.layout.layers.length,1);assert.equal(result.layout.stock.width,250);
  const pasted=result.layout.groups.at(-1);assert.notEqual(pasted.id,layout.groups[0].id);assert.equal(pasted.dx,14);assert.equal(pasted.dy,17);assert.deepEqual(pasted.items,layout.groups[0].items);
  const again=await pasteSelection(captured.text,result,result.layout,parse);assert.equal(again.sources.length,2);assert.equal(again.layout.groups.at(-1).dx,24);
  layout.layers[0].operation.speed=900;
  const changed=await pasteSelection(captured.text,active,layout,parse);assert.equal(changed.layout.layers.length,2);assert.equal(changed.layout.layers[0].operation.speed,900);assert.equal(changed.layout.layers[1].operation.speed,1234);
});
test('paste into another study prunes unused sources and remaps selected source indices',async()=>{
  const {active,layout}=await fixture();const captured=await captureSelection(active,{layout,selected:[1]});
  const empty=await pasteSelection(captured.text,null,null,parse);assert.deepEqual(empty.sources,[active.sources[1]]);assert.equal(empty.layout.groups[0].items[0].index,0);assert.equal(empty.layout.stock.width,400);
  const otherSources=[active.sources[1],active.sources[0]],other={sources:otherSources,doc:await parse(otherSources)};
  const otherLayout=structuredClone(layout);otherLayout.groups=[];
  const mapped=await pasteSelection((await captureSelection(active,{layout,selected:[0,1]})).text,other,otherLayout,parse);
  assert.equal(mapped.sources.length,2);assert.deepEqual(mapped.layout.groups.map(g=>g.items.map(i=>i.index)),[[1,2],[0]]);
});
test('invalid clipboard, selection, locked artwork and budget overflow reject without mutation',async()=>{
  const {active,layout}=await fixture();const original=structuredClone({active,layout});
  for(const selected of [[],[999],[0,0],[0.5]])await assert.rejects(captureSelection(active,{layout,selected}));
  for(const text of ['plain text','{}','null','{"format":"LaserTool-artwork-clipboard","version":99}'])await assert.rejects(pasteSelection(text,active,layout,parse));
  const captured=await captureSelection(active,{layout,selected:[0]});const invalid=JSON.parse(captured.text);invalid.layout.groups[0].items[0].index=999;await assert.rejects(pasteSelection(JSON.stringify(invalid),active,layout,parse));
  assert.deepEqual({active,layout},original);
  layout.layers[0].locked=true;await assert.rejects(captureSelection(active,{layout,selected:[0]}));layout.layers[0].locked=false;
  const max={...layout,groups:Array.from({length:2000},(_,i)=>({...structuredClone(layout.groups[0]),id:'part-'+i}))};
  await assert.rejects(pasteSelection(captured.text,active,max,parse),/2,000 part/);
});
test('copying a material-test sample does not copy its observation notebook',async()=>{
 const {active,layout}=await fixture();layout.version=6;layout.experiment={version:1,kind:'grid',title:'Experiment',material:'Batch',thickness:3,measuredThickness:2.8,createdOn:'2026-10-24',samples:[{id:'sample',groupId:layout.groups[0].id,layerId:layout.layers[0].id,label:'A1',description:'Generated sample',result:null}]};
 const captured=await captureSelection(active,{layout,selected:[0]});const saved=JSON.parse(captured.text);assert.equal(saved.layout.version,5);assert.equal(saved.layout.experiment,undefined);assert.ok(layout.experiment);
 const pasted=await pasteSelection(captured.text,null,null,parse);assert.equal(pasted.layout.experiment,undefined);assert.equal(pasted.layout.layers[0].operation.speed,1234);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupBounds, placement, translate, contains, outsideBed } from '../desktop/ui/layout.mjs';
const bed = { width:400, height:415 };
const doc = { paths:[{points:[{x:-100,y:-60},{x:100,y:40}]},{points:[{x:-50,y:-40},{x:-30,y:-20}]}] };
const groups = () => [{items:[{index:0,dx:0,dy:0}],dx:-10,dy:5},{items:[{index:1,dx:3,dy:2}],dx:4,dy:-2}];
test('corner placement preserves scale, internal offsets and relative spacing', () => {
  const layout=groups(), source=JSON.stringify(doc), before=structuredClone(layout);
  const b=groupBounds(doc,layout), move=placement(b,bed,'corner',10);
  assert.equal(move.fits,true); translate(layout,move.dx,move.dy);
  assert.deepEqual(groupBounds(doc,layout),{minX:10,minY:10,maxX:210,maxY:110});
  assert.equal(layout[1].dx-layout[0].dx,before[1].dx-before[0].dx);
  assert.equal(layout[1].dy-layout[0].dy,before[1].dy-before[0].dy);
  assert.deepEqual(layout.map(g=>g.items),before.map(g=>g.items));
  assert.equal(JSON.stringify(doc),source);
});
test('centering an oversized layout reports overflow without scaling it', () => {
  const b={minX:-600,minY:-280,maxX:127,maxY:129};
  const move=placement(b,bed,'center',10);assert.equal(move.fits,false);
  const result={minX:b.minX+move.dx,minY:b.minY+move.dy,maxX:b.maxX+move.dx,maxY:b.maxY+move.dy};
  assert.equal(result.maxX-result.minX,727);assert.equal((result.minX+result.maxX)/2,200);assert.equal(outsideBed(result,bed),true);
});
test('invalid placement is rejected before any group is changed', () => {
  for (const margin of [-1,200,NaN,Infinity]) assert.throws(()=>placement(groupBounds(doc,groups()),bed,'corner',margin));
  const layout=groups();layout[1].dx=1e7;const before=structuredClone(layout);
  assert.throws(()=>translate(layout,1,0));assert.deepEqual(layout,before);
});
test('marquee contains complete groups, and bed edges tolerate only numerical noise', () => {
  const box={minX:0,minY:0,maxX:100,maxY:100};
  assert.equal(contains(box,{minX:5,minY:5,maxX:90,maxY:90}),true);
  assert.equal(contains(box,{minX:5,minY:5,maxX:101,maxY:90}),false);
  assert.equal(outsideBed({minX:-1e-10,minY:0,maxX:400,maxY:415},bed),false);
  assert.equal(outsideBed({minX:-0.001,minY:0,maxX:400,maxY:415},bed),true);
});
test('workshop title, machine panel and footer show the packaged version', async () => {
  const { readFileSync } = await import('node:fs');
  const read = file => readFileSync(new URL('../'+file,import.meta.url),'utf8');
  const { version } = JSON.parse(read('package.json'));
  const html = read('desktop/ui/index.html');
  for (const fragment of ['LaserTool '+version+' · Workshop','<span>'+version+'</span>','Workshop / '+version+'</span>']) assert.ok(html.includes(fragment),fragment);
});

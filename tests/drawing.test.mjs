import test from 'node:test';
import assert from 'node:assert/strict';
import {
  line,
  point,
  arcThrough,
  splitCubic,
  boolean,
  area,
  offsetPaths,
} from '../desktop/ui/draw-geometry.mjs';
const square = (a, b) => line([point(a, a), point(b, a), point(b, b), point(a, b)], true);
test('Arc follows through point and rejects collinear points', () => {
  const arc = arcThrough(point(1, 0), point(0, -1), point(-1, 0));
  assert.equal(arc.sweep, -180);
  assert.equal(arc.radius, 1);
  assert.throws(() => arcThrough(point(0, 0), point(1, 1), point(2, 2)), /collinear/);
});
test('Closed paths have one closing vertex and positive or negative area', () => {
  assert.equal(line(square(1, 3).points, true).points.length, 5);
  assert.throws(() => line([point(1, 1), point(2, 2), point(3, 3)], true), /area/);
});
test('Cubic split preserves the tangent at the midpoint', () => {
  const [, m] = splitCubic({ ...point(0, 0), out: point(0, 4) }, { ...point(4, 0), in: point(4, 4) }, 0.5);
  assert.deepEqual([m.x, m.y, m.in.y, m.out.y], [2, 3, 3, 3]);
});
test('Difference creates a hole with opposite winding', () => {
  const paths = boolean([square(0, 10)], [square(2, 8)], 'Difference');
  assert.equal(paths.length, 2);
  assert.equal(Math.abs(paths.reduce((a, p) => a + area(p.points), 0)), 64);
});
test('Offset grows the outside and rejects collapsed geometry', () => {
  const offset = (d) => offsetPaths([square(0, 10)], d, 'Miter', 'Round', 2);
  assert.equal(Math.abs(area(offset(1)[0].points)), 144);
  assert.throws(() => offset(-6), /collapsed/);
});

import { spline, moveHandle, curve, dist, geometry } from '../desktop/ui/draw-geometry.mjs';
test('unequal spline spans interpolate every anchor with aligned tangents and bounded handles',()=>{
  const points=[point(1,1),point(1.1,1),point(50,60),point(90,3),point(95,4)];
  for(const closed of [true,false]){
    const ns=spline(points,closed);
    const path=curve(ns,closed);
    for(const [i,n] of ns.entries()){
      assert.ok(path.points.some(p=>dist(p,points[i])<1e-8));
      if(!closed && (i===0||i===ns.length-1))continue;
      assert.ok(Math.abs((n.x-n.in.x)*(n.out.y-n.y)-(n.y-n.in.y)*(n.out.x-n.x))<1e-9);
      assert.ok(dist(n,n.in)<=dist(n,ns[(i+ns.length-1)%ns.length])/3+1e-9);
    }
    assert.equal(path.closed,closed);
  }
  assert.throws(()=>spline([points[0],points[0]]));
  assert.throws(()=>spline(points.slice(0,2),true));
});
test('handle drag preserves opposite reach, Shift mirrors and Alt isolates',()=>{
 const node={x:2,y:2,in:point(1,2),out:point(3,2)};
 moveHandle(node,'out',point(2,5),false,false);
 assert.deepEqual(node.in,point(2,1));
 moveHandle(node,'out',point(5,2),true,false);
 assert.deepEqual(node.in,point(2,1));
 moveHandle(node,'out',point(5,2),false,true);
 assert.deepEqual(node.in,point(-1,2));
});
test('all bundled faces follow a spline and reject overflow',()=>{
 const guide=curve(spline([point(1,1),point(30,8),point(70,1)]),false).points;
 for(const font of ['inter','ibm-plex-mono','roboto-slab']){
   const s={kind:'Text',text:'ABC',font,height:4,tracking:0,spacing:1,align:'Center',guide};
   assert.ok(geometry(s).length>=3);
   assert.throws(()=>geometry({...s,height:100}),/overflow/);
 }
});

import {coverage,detachText} from '../desktop/ui/draw-geometry.mjs'
test('Coverage lists unique unsupported characters and only compatible replacements',()=>{
 const s={font:'roboto-slab',bold:true,italic:true}
 const report=coverage(s,'AV\n12')
 assert.equal(report.available,false)
 assert.deepEqual(report.alternatives[0],{font:'roboto-slab',italic:false})
 assert.deepEqual(coverage({...s,italic:false},'🚀🚀A').missing,['🚀'])
 assert.equal(coverage(s,'🚀').alternatives.length,0)
 assert.equal(coverage({font:'unknown'},'abc').available,false)
})
test('Straightening reversed lettering starts at the last guide point without mutating it',()=>{
 const s={guide:[{x:0,y:0},{x:4,y:3}],reverse:true,offset:8,text:'Test'}
 const flat=detachText(s)
 assert.deepEqual([flat.x,flat.y,flat.offset,flat.align],[4,3,0,'Left'])
 assert.equal(flat.guide,undefined)
 assert.equal(s.guide.length,2)
})

import {contourFill,spiral} from '../desktop/ui/draw-geometry.mjs';
test('successive insets collapse independently and exclude holes',()=>{
 const paths=contourFill([square(0,10),square(3,7)],1,.5);
 assert.ok(paths.length>=2);
 for(const path of paths)for(const p of path.points)
   assert.ok(p.x<=3||p.x>=7||p.y<=3||p.y>=7);
 assert.deepEqual(contourFill([square(0,10)],1,.5,true).map(p=>Math.round(Math.abs(area(p.points)))),[1,9,25,49,81]);
 assert.throws(()=>contourFill([square(0,1)],1,2),/remain/);
 assert.throws(()=>contourFill([square(0,1)],0,0));
});
test('adaptive spiral respects bounds, direction and interpolation tolerance',()=>{
 const v={x:11,y:11,radius:10,spacing:.25,tolerance:.005},bed={width:22,height:22};
 const path=spiral(v,bed);
 assert.equal(path.closed,false);
 assert.deepEqual(spiral({...v,inward:true},bed).points,path.points.slice().reverse());
 for(let i=1;i<path.points.length;i++){
   const a=path.points[i-1],b=path.points[i],r=(dist(a,v)+dist(b,v))/2,theta=2*Math.PI*r/v.spacing;
   assert.ok(Math.hypot((a.x+b.x)/2-v.x-r*Math.cos(theta),(a.y+b.y)/2-v.y-r*Math.sin(theta))<=v.tolerance+1e-10);
 }
 assert.throws(()=>spiral({...v,x:2},bed));
});

import test from 'node:test'
import assert from 'node:assert/strict'
import {grid,quantize,sliceMap} from '../desktop/ui/relief.mjs'
import {validateProject,newLayer} from '../desktop/ui/project.mjs'
import {plan} from '../desktop/ui/miyachi-plan.mjs'
import {engravingReview} from '../desktop/ui/engrave.mjs'
test('Grayscale, alpha, inversion and repeated depth masks',()=>{
 const g=grid(4,1,4,1,4)
 const pixels=[0,0,0,255,128,128,128,255,255,255,255,255,0,0,0,0]
 const data=quantize(pixels,g,false)
 assert.deepEqual([...data],[4,2,0,0])
 assert.deepEqual([...quantize(pixels,g,true)],[0,2,4,0])
 const {slices,length}=sliceMap(data,g,true)
 assert.equal(length,6)
 assert.deepEqual(slices[0].items[0].draw.points,[{x:0,y:.5},{x:2,y:.5}])
 assert.deepEqual(slices[1].items[0].draw.points,[{x:.5,y:1},{x:.5,y:0}])
 assert.equal(slices[3].items.length,1)
})
test('Keep islands separate and preserve top-left image orientation',()=>{
 const g=grid(3,2,3,1,1)
 const {slices}=sliceMap([1,0,1,1,0,1],g,false)
 const lines=slices[0].items.map(i=>i.draw.points)
 assert.equal(lines.length,4)
 assert.deepEqual(lines[0],[{x:0,y:1.5},{x:1,y:1.5}])
 assert.deepEqual(lines[2],[{x:3,y:.5},{x:2,y:.5}])
 assert.throws(()=>grid(10,100,100,.1,8))
 assert.throws(()=>grid(1,1,400,.01,48))
 assert.throws(()=>sliceMap([0],grid(1,1,1,1,1),true))
})
test('Repeat persistence, validation and incompatible post guards',()=>{
 const repeat={count:3,seconds:12.5,air:true}
 const p={version:5,repeat,layers:[{...newLayer('A'),repeat}],groups:[]}
 const saved=validateProject(JSON.parse(JSON.stringify(p)),{paths:[]})
 assert.deepEqual(saved.repeat,repeat)
 assert.deepEqual(saved.layers[0].repeat,repeat)
 assert.throws(()=>plan({},saved),/DAT/)
 assert.throws(()=>engravingReview({paths:[{cooling:{seconds:20}}],placement:{mode:'bed'},rehearsalAllowed:true},[0,0]),/repeat/i)
 for(const count of [0,1.1,101,NaN])assert.throws(()=>validateProject({...p,repeat:{...repeat,count}},{}))
})

import {parseSTL,projectMesh,meshDepth,staircase} from '../desktop/ui/surface.mjs'
const facet=points=>'facet normal 0 0 1\nouter loop\n'+points.map(p=>'vertex '+p.join(' ')).join('\n')+'\nendloop\nendfacet\n'
const stl=s=>new TextEncoder().encode('solid test\n'+s+'endsolid test\n').buffer
test('Top projection ignores underlying faces and preserves holes when inverted',()=>{
 const top=[[0,0,0],[1,0,1],[0,1,0]]
 const mesh=parseSTL(stl(facet(top)+facet(top.map(([x,y])=>[x,y,-3]))))
 const projection=projectMesh(mesh,{rows:2,cols:2})
 assert.deepEqual([...meshDepth(projection,4,false)],[4,0,4,0])
 assert.deepEqual([...meshDepth(projection,4,true)],[0,0,0,4])
 assert.throws(()=>parseSTL(stl('facet normal 0 0 1\n')))
 assert.throws(()=>parseSTL(stl(facet([[0,0,NaN],[1,0,0],[0,1,0]]))))
})
test('Binary STL with solid header, fractional units and projection budget',()=>{
 const buffer=new ArrayBuffer(134),view=new DataView(buffer)
 new Uint8Array(buffer).set(new TextEncoder().encode('solid'))
 view.setUint32(80,1,true)
 ;[0,0,0,.5,0,0,0,.25,1].forEach((v,i)=>view.setFloat32(96+4*i,v,true))
 const m=parseSTL(buffer)
 assert.equal(grid(m.width,m.height,40,1,4).height,20)
 assert.deepEqual([...meshDepth(projectMesh(m,{rows:2,cols:2}),5,false)],[0,0,5,5])
 assert.throws(()=>parseSTL(buffer.slice(0,-1)))
 view.setFloat32(96,Infinity,true)
 assert.throws(()=>parseSTL(buffer))
})
test('Calibration sample has a known pass count per band',()=>{
 const g=grid(3,1,12,1,4),d=staircase(g)
 assert.deepEqual([...d.slice(0,12)],[1,1,1,2,2,2,3,3,3,4,4,4])
 assert.deepEqual(sliceMap(d,g,false).slices.map(s=>s.items[0].draw.points[0].x),[0,3,6,9])
 assert.throws(()=>staircase({...g,levels:20}))
})

import {bands,depthMapper} from '../desktop/ui/depth-library.mjs';
test('measured bands map normalized depth to the nearest observed mean only',()=>{
 const rows=bands('1 1.2\n3 3.2\n5 5.2');
 assert.throws(()=>depthMapper(rows,6),/measured/);
 const m=depthMapper(rows,4.9);
 assert.deepEqual([0,.2,.6,1].map(m.map),[0,1,2,3]);
 assert.ok(m.summary().worst<.21);
 assert.ok(Math.abs(m.summary().spread-.2)<1e-10);
 assert.deepEqual([...quantize([0,0,0,255,255,255,255,255,0,0,0,0],{cols:3,rows:1,levels:3},false,m)],[3,0,0]);
});
test('reject ambiguous depth data and extrapolation',()=>{
 for(const bad of ['','1\n2','1 1\n1 1','1 3\n2 4','1 1\nNaN 2','0 0\n1 2','1 2\n-3 5'])assert.throws(()=>bands(bad));
 const rows=bands('1 1\n3 3');
 assert.throws(()=>depthMapper(rows,-1));
 assert.equal(depthMapper(rows,2).map(1),1);
});

import {section} from '../desktop/ui/section.mjs'
test('Sections follow local XY, preserve voids and use measured means',()=>{
 const model={config:{cols:3,rows:2,width:6,height:2,levels:2},
  depth:[1,0,2,2,1,0],fraction:i=>[.5,null,.9,1,.6,0][i]}
 const x=section(model,'X',0)
 assert.equal(x.offset,.5)
 assert.deepEqual(x.samples.map(v=>v.actual),[2,1,0])
 model.mapper={target:10,rows:[{mean:0},{mean:4},{mean:11}]}
 const y=section(model,'Y',1)
 assert.equal(y.offset,3)
 assert.deepEqual(y.samples,[{wanted:6,actual:4},null])
 assert.equal(y.error,2)
 assert.equal(y.missing,1)
 assert.equal(section(model,'Y',2).max,11)
})

import {numericMap} from '../desktop/ui/relief.mjs'
test('Numeric PNG preserves adjacent levels and averages cell footprints',()=>{
 const image={width:3,height:1,samples:Uint8Array.of(0,0,128,0,128,1)}
 const direct=numericMap(image,{cols:3,rows:1},true)
 assert.equal(direct(2)-direct(1)>0,true)
 assert.equal(direct(2),32769/65535)
 const half=numericMap(image,{cols:2,rows:1},false)
 assert.equal(half(0),1-32768/3/65535)
 const wide=numericMap(image,{cols:6,rows:2},true)
 assert.equal(wide(11),direct(2))
 assert.throws(()=>numericMap({...image,height:3},{cols:1,rows:1},false))
})

import {sectionCSV} from '../desktop/ui/section.mjs'
test('Section sheet uses signed coordinates, retains gaps and records the reference',()=>{
 const profile={span:3,offset:7,unit:'µm',samples:[{wanted:6,actual:4,stacked:true},null]}
 const csv=sectionCSV(profile,'Y',5,-1)
 assert.equal(csv.split('\n')[1],'7,0.75,-1,1,2,1,5,-1')
 assert.equal(csv.split('\n')[2],'7,2.25,,,,0,5,-1')
 assert.match(sectionCSV(profile,'X',0,1),/0.75,7,6,4,-2,1,0,1/)
})
test('Stacked STL intersections distinguish duplicate faces from hidden levels',()=>{
 const triangle=z=>[0,0,z,1,0,z,0,1,z]
 const top=[0,0,5,1,0,6,0,1,6]
 const project=levels=>projectMesh({vertices:[...levels.flatMap(triangle),...top]},{cols:4,rows:4})
 assert.equal(project([1,1]).hidden,0)
 const triple=project([1,3])
 assert.ok(triple.hidden>0)
 assert.deepEqual(triple.z,project([1]).z)
 assert.deepEqual(triple.stacked,project([3,1]).stacked)
})

test('rotated scans clip at holes and stay inside every selected cell for both diagonals',()=>{
 const g=grid(7,5,7,1,4), depth=Array.from({length:35},(_,i)=>i%4?4:0)
 const {slices}=sliceMap(depth,g,true,{rotate:true,interlace:true})
 assert.equal(slices.length,4)
 for(const [index,s] of slices.entries()){
  const seen=new Set()
  for(const {draw:{points:[a,b]}} of s.items){
   const dx=b.x-a.x,dy=b.y-a.y
   assert.ok(Math.hypot(dx,dy)>0)
   if(index===1||index===3)assert.ok(Math.abs(dx-(index===1?dy:-dy))<1e-8)
   else assert.equal(index===0?dy:dx,0)
   for(let j=0;j<100;j++){
    const t=(j+.5)/100,x=a.x+t*dx,y=a.y+t*dy
    assert.ok(x>=0&&x<7&&y>=0&&y<5)
    const cell=Math.floor(5-y)*7+Math.floor(x)
    assert.equal(depth[cell],4)
    seen.add(cell)
   }
  }
  assert.equal(seen.size,depth.filter(Boolean).length)
 }
})
test('interlacing changes visitation order without losing rows',()=>{
 const g=grid(1,5,1,1,1)
 const {slices}=sliceMap([1,1,1,1,1],g,false,{interlace:true})
 assert.deepEqual(slices[0].items.map(i=>Number(i.draw.points[0].y.toFixed(8))),[4.5,2.5,.5,3.5,1.5])
})

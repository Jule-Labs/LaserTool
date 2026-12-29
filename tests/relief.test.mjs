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

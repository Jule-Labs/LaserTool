import test from 'node:test'
import assert from 'node:assert/strict'
import {defaults,settings,machineKey,geometry,tones,planRaster} from '../desktop/ui/raster.mjs'
const config={...defaults,width:4,pitch:1,power:10,offset:.3}
const job={config,pixels:Uint8Array.of(255,255,0,128,255,0,0,64),cols:4,rows:2,height:2}
const field={width:400,height:415}
test('Alternating scan, merged runs, blank travel, shift and power',()=>{
 const r=planRaster(job,field,true)
 assert.equal(r.blocks,6)
 assert.equal(r.scans,2)
 assert.match(r.code,/G0 X8 Y11.5\nM4 S0\nF1200\nG1 X10 S0\nG1 X12 S100\nG1 X13 S0\nG1 X14 S50\nG1 X16 S0/)
 assert.match(r.code,/M5 S0\nG0 X16.3 Y10.5\nM4 S0\nF1200\nG1 X14.3 S0\nG1 X13.3 S25\nG1 X11.3 S0\nG1 X10.3 S100\nG1 X8.3 S0\nM5 S0\nM9\nM2/)
 assert.doesNotMatch(planRaster({...job,config:{...config,bidirectional:false}},field,true).code,/16.3/)
})
test('Travel fits, blank jobs and unsupported grids fail closed',()=>{
 for(const patch of [{x:1},{x:394},{y:414},{power:0},{speed:NaN},{left:60,right:50},{pitch:.001}]){
  assert.throws(()=>planRaster({...job,config:{...config,...patch}},field,true))
 }
 assert.throws(()=>planRaster({...job,pixels:new Uint8Array(8)},field,true))
 assert.throws(()=>geometry(400,400,{...config,width:400,pitch:.025}))
 assert.equal(geometry(400,200,{...config,rotation:90,left:50}).height,4)
 assert.throws(()=>settings({...config,method:'unknown'}))
})
test('All modes respect transparent pixels, polarity and diffusion boundaries',()=>{
 const rgba=Uint8Array.of(0,0,0,255,255,255,255,255,0,0,0,0,128,128,128,255)
 for(const method of ['gray','threshold','floyd','atkinson']){
  const a=tones(rgba,2,2,{...config,method})
  const b=tones(rgba,2,2,{...config,method,invert:true})
  assert.deepEqual([...a.slice(0,3)],[255,0,0])
  assert.deepEqual([...b.slice(0,3)],[0,255,0])
  if(method!=='gray')assert.ok([...a].every(x=>x===255||x===0))
 }
})

import {scanTest,correctionKey} from '../desktop/ui/raster.mjs'
test('Calibration pairs cancel reverse correction and use requested speeds and travel',()=>{
 const input={config,speeds:[600,2400]}
 const {code,top}=scanTest(input,field,true)
 assert.equal(top,22.6)
 assert.equal(code.match(/^M2$/gm).length,1)
 assert.equal(code.match(/^F600$/gm).length,16)
 assert.equal(code.match(/^F2400$/gm).length,16)
 assert.equal(code.match(/^G0 X52 /gm).length,8)
 assert.equal(code.match(/^G0 X8 /gm).length,24)
 assert.throws(()=>scanTest(input,{width:51,height:100}))
 assert.throws(()=>scanTest({...input,speeds:[600,600]},field))
 const a={kind:'grbl',id:'a',field}
 assert.notEqual(correctionKey(a,100),correctionKey(a,101))
 assert.notEqual(correctionKey(a,100),correctionKey({...a,id:'b'},100))
})

import {auditRaster} from '../desktop/ui/raster-audit.mjs'
test('Independent raster reader rejects changed power, overscan, direction, placement, air and feed',()=>{
 const {code,audit}=planRaster(job,field,true)
 assert.equal(audit.scans,2)
 assert.equal(audit.marked,5)
 for(const [a,b] of [['S100','S99'],['X10 S0','X10 S10'],['X13.3','X18.3'],['Y11.5','Y11.6'],['M9','M8'],['F1200','F1500'],['M2','M4']]){
  assert.throws(()=>auditRaster(job,code.replace(a,b)),/verification failed/)
 }
})
test('Checkerboard and random row programs round trip with empty rows, both directions, air and fractional grids',()=>{
 let seed=42
 for(let i=1;i<=80;i++){
  const c={...config,bidirectional:i%3===0,air:i%2===0,overscan:i%4?.123:0,width:1+i*.086,pitch:.073,offset:-.25}
  const height=1.145,cols=Math.ceil(c.width/c.pitch),rows=Math.ceil(height/c.pitch)
  const pixels=Uint8Array.from({length:cols*rows},(_,j)=>Math.floor(j/cols)===1?0:i%2?j%2*255:(seed=seed*16807%2147483647)%256)
  const r=planRaster({config:c,height,cols,rows,pixels},field,true)
  assert.equal(r.audit.scans,r.scans)
  assert.equal(r.audit.marked,r.marked)
 }
})

import {studyImage,prepareImage,combineProgram} from '../desktop/ui/study-image.mjs'
test('Mixed file requires explicit image output, valid placement, profile and stock',()=>{
 const image={name:'test',profile:'a',binding:machineKey({kind:'grbl',id:'a',field}),config,source:'AAAA',height:2,rows:2,cols:4,cells:Buffer.from(job.pixels).toString('base64'),enabled:false}
 const layout={...studyImage(image),placement:{mode:'bed'},stock:{enabled:true,x:10,y:10,width:5,height:3}}
 const p={kind:'grbl',id:'a',field}
 assert.equal(prepareImage(layout,p),null)
 layout.image.enabled=true
 assert.throws(()=>prepareImage(layout,{...p,id:'b'}))
 assert.throws(()=>prepareImage({...layout,placement:{mode:'relative'}},p))
 assert.throws(()=>prepareImage({...layout,repeat:{count:2}},p))
 assert.throws(()=>prepareImage({...layout,stock:{...layout.stock,width:4}},p))
 const r=prepareImage(layout,p,true)
 assert.equal(r.audit.scans,2)
 const code=combineProgram(r,'M5 S0\nG21 G90 G94 G17\nM5 S0\n')
 assert.equal(code.match(/^M2$/gm).length,1)
 assert.throws(()=>combineProgram(r,'M5 S0\nG21 G90 G94 G17\nG91\nM5 S0\n'))
})

import {scanTimeline,scanAt} from '../desktop/ui/scan-playback.mjs'
test('Mixed playback follows audited scan endpoints, shifts, links and reverse power',()=>{
 const {scanRows,seconds}=planRaster(job,field,true)
 const track=scanTimeline(job,scanRows,{x:20,y:12})
 const at=t=>scanAt(track,t,job,job.pixels)
 assert.equal(track.moves.length,4)
 assert.ok(track.total>seconds)
 assert.equal(at(0).x,8)
 assert.equal(at(0).overscan,true)
 assert.equal(at(.125).power,100)
 assert.equal(at(.225).power,0)
 assert.equal(at(.4).travel,true)
 const back=track.moves[2].start
 assert.equal(at(back).x,16.3)
 assert.equal(at(back+.125).power,25)
 assert.equal(at(back+.275).power,100)
 assert.equal(at(track.total-.01).travel,true)
 assert.equal(at(track.total),null)
})
test('Skipped rows preserve physical direction and exact nominal scan duration',()=>{
 const blank={...job,pixels:Uint8Array.of(0,0,0,0,255,255,255,255)}
 const plan=planRaster(blank,field,true)
 assert.deepEqual(plan.scanRows,[1])
 const track=scanTimeline(blank,plan.scanRows)
 assert.equal(track.total,plan.seconds)
 assert.deepEqual(track.moves[0].a,{x:16.3,y:10.5})
})

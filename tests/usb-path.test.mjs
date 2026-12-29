import test from 'node:test'
import assert from 'node:assert/strict'
import {route,progressPercent} from '../desktop/ui/usb-path.mjs'
const shape={points:[{x:10,y:15},{x:30,y:20},{x:30,y:35}],closed:true}
test('Frames return to machine start and current position uses the chosen anchor',()=>{
 const f=route('frame',[shape],[50,60],[50,60],'center')
 assert.deepEqual(f.points,[[40,50],[60,50],[60,70],[40,70],[40,50],[50,60]])
 const t=route('trace',[shape],[1,2],null)
 assert.deepEqual(t.points,[[10,15],[30,20],[30,35],[10,15],[1,2]])
 assert.throws(()=>route('trace',[shape],[0,0],[0,0],'center'))
})
test('Dry route preserves passes and transfers and does not add return travel',()=>{
 const r=route('dry',[shape,{kind:'travel',points:[{x:20,y:25}]},shape],[35,35],null)
 assert.equal(r.points.length,9)
 assert.equal(r.travel[4],true)
 assert.deepEqual(r.points.at(-1),[10,15])
})
test('Moonfox return to start stays below 100% until the last target completes',()=>{
 assert.equal(progressPercent(0,0),0)
 assert.equal(progressPercent(850,851),99)
 assert.equal(progressPercent(49999,50000),99)
 assert.equal(progressPercent(851,851),100)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {engravingReview} from '../desktop/ui/engrave.mjs'
const start=[.025,.025]
const stroke={kind:'line',powered:true,operation:{kind:'score',passes:1,power:10,speed:2400,airAssist:false},points:[{x:165,y:219.471344},{x:171,y:219.471344}]}
const plan={rehearsalAllowed:true,placement:{mode:'bed'},paths:[stroke]}
test('Star stroke has a single mark and two off transfers',()=>{
 const r=engravingReview(plan,start)
 assert.deepEqual(r.job,{start,power:10,feed:2400,points:[[165,219.471],[171,219.471],start],travel:[true,false,true]})
 assert.match(r.summary,/10% · 2400 mm\/min/)
})
test('Live preview requires eligible single pass line operations',()=>{
 for(const patch of [{power:0},{power:11},{speed:600},{kind:'cut'},{passes:2},{airAssist:true},{speed:NaN}]){
  assert.throws(()=>engravingReview({...plan,paths:[{...stroke,operation:{...stroke.operation,...patch}}]},start))
 }
 for(const patch of [{paths:[]},{rehearsalAllowed:false},{placement:{mode:'relative'}},{paths:[stroke,{...stroke,powered:false}]}])assert.throws(()=>engravingReview({...plan,...patch},start))
})

test('desktop gate requires positive native arm and consumes each review once',async()=>{
 const {readFileSync}=await import('node:fs')
 const {runInNewContext}=await import('node:vm')
 const {EventEmitter}=await import('node:events')
 const {PassThrough}=await import('node:stream')
 const child=new EventEmitter()
 Object.assign(child,{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough()})
 let wire='',handler,choice=0
 child.stdin.on('data',data=>{wire+=data})
 const module={}
 const imports={
  'node:child_process':{spawn:()=>child},
  'node:readline':await import('node:readline'),
  './connections.cjs':{listPorts:async()=>[{path:'MOCK'}]},
  electron:{dialog:{showMessageBox:async()=>({response:choice})}}
 }
 runInNewContext(readFileSync(new URL('../desktop/usb.cjs',import.meta.url),'utf8'),{module,require:key=>imports[key],process:{platform:'win32'}})
 const frame={url:'test'},web=Object.assign(new EventEmitter(),{mainFrame:frame,send(){},isDestroyed:()=>false})
 const win=Object.assign(new EventEmitter(),{webContents:web,isFocused:()=>true})
 module.exports({handle:(_,fn)=>handler=fn},win,'test','mock',new EventEmitter())
 const call=(action,id)=>handler({senderFrame:frame},action,id)
 await call('connect','MOCK')
 child.stdout.write('READY true\n')
 await assert.rejects(call('engrave',1))
 await call('review',engravingReview(plan,start).job)
 child.stdout.write('REVIEWED 1 10 2400 57\nREADY true\n')
 assert.equal(await call('arm',1),false)
 await assert.rejects(call('engrave',1))
 choice=1
 assert.equal(await call('arm',1),true)
 await assert.rejects(call('engrave',2))
 await call('engrave',1)
 child.stdout.write('READY true\n')
 await assert.rejects(call('engrave',1))
 assert.equal(wire.split('engrave 1\n').length,2)
 await call('stop')
})

test('Contour review preserves geometry, counts short moves and verified-group stops',()=>{
 const points=Array.from({length:14},(_,i)=>({x:100+i*.25,y:100}))
 const p={...plan,paths:[{...stroke,points},stroke]}
 const a=engravingReview(p,start),b=engravingReview(p,start,'contour')
 assert.deepEqual(b.job,{...a.job,delivery:'contour'})
 assert.equal(b.quality.short,13)
 assert.equal(b.quality.minimum,6.25)
 assert.deepEqual(b.quality.stops,[[103,100]])
 assert.throws(()=>engravingReview(p,start,'direct'))
})

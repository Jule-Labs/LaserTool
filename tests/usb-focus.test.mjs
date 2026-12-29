import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {createInterface} from 'node:readline'

async function session(){
 const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough()})
 let commands='',handle,focused=true
 child.stdin.on('data',data=>{commands+=data})
 const power=new EventEmitter()
 const frame={url:'test'}
 const web=Object.assign(new EventEmitter(),{mainFrame:frame,isDestroyed:()=>false,send:()=>{}})
 const win=Object.assign(new EventEmitter(),{webContents:web,isFocused:()=>focused})
 const modules={
  'node:child_process':{spawn:()=>child},'node:readline':{createInterface},
  './connections.cjs':{listPorts:async()=>[{path:'TEST'}]},
  electron:{dialog:{showMessageBox:async()=>({response:1})}}
 }
 const module={}
 runInNewContext(readFileSync(new URL('../desktop/usb.cjs',import.meta.url),'utf8'),{module,require:key=>modules[key],process:{platform:'win32'}})
 module.exports({handle:(_,fn)=>{handle=fn}},win,'test','mock',power)
 const send=(...args)=>handle({senderFrame:frame},...args)
 const emit=line=>child.stdout.write(line+'\n')
 await send('connect','TEST')
 emit('READY true')
 const arm=async()=>{
  await send('review',{points:[]})
  emit('REVIEWED 1 10 2400 2')
  emit('READY true')
  assert.equal(await send('arm',1),true)
 }
 return {send,emit,arm,power,win,commands:()=>commands,blur:()=>{focused=false;win.emit('blur')},focus:()=>{focused=true}}
}

test('authorized engraving advances and pauses across window switches',async()=>{
 const s=await session()
 await s.arm()
 await s.send('engrave',1)
 s.blur()
 s.emit('CHECKPOINT 1')
 await assert.rejects(s.send('next',2))
 await s.send('next',1)
 s.emit('CHECKPOINT 2')
 await s.send('pause',2)
 s.emit('PAUSED 2')
 s.focus()
 await s.send('resume',2)
 assert.match(s.commands(),/engrave 1\nnext 1\npause 2\nresume 2\n$/)
 s.emit('READY true')
 await s.send('motion',{isolated:true,points:[]})
 s.blur()
 s.emit('CHECKPOINT 1')
 await assert.rejects(s.send('next',1))
 assert.match(s.commands(),/stop\n$/)
})
test('blur disarms before Start even after refocus',async()=>{
 const s=await session()
 await s.arm()
 s.blur()
 s.focus()
 await assert.rejects(s.send('engrave',1))
 assert.doesNotMatch(s.commands(),/^engrave /m)
})
test('no background resume',async()=>{
 const s=await session()
 await s.arm()
 await s.send('engrave',1)
 s.emit('CHECKPOINT 1')
 await s.send('pause',1)
 s.emit('PAUSED 1')
 s.blur()
 await assert.rejects(s.send('resume',1))
 assert.doesNotMatch(s.commands(),/resume/)
})
for(const event of ['lock-screen','suspend','close'])test(event+' stops an engraving',async()=>{
 const s=await session()
 await s.arm()
 await s.send('engrave',1)
 s.blur()
 ;(event==='close'?s.win:s.power).emit(event)
 assert.match(s.commands(),/stop\n$/)
})

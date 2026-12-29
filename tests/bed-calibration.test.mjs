import test from 'node:test'
import assert from 'node:assert/strict'
import {detect,calibrate,project,rectify} from '../desktop/ui/bed-calibration.mjs'
import {black,centre,svg,tiles} from '../desktop/ui/bed-markers.mjs'
// Independent inverse camera projection, including rotation, keystone and lens distortion.
function capture(angle,k){
 const width=1280,height=720,data=new Uint8ClampedArray(width*height*4)
 const c=Math.cos(angle),s=Math.sin(angle)
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const u=(x-640)/1280,v=(y-360)/1280,d=1+k*(u*u+v*v)+.25*u-.13*v
  const a=(u*c+v*s)*1070/d+200,b=(u*s-v*c)*1070/d+207.5
  const col=Math.round((a-32)/112),row=Math.round((b-32.5)/116.5),id=4*row+col
  const [mx,my]=centre(id),i=Math.floor((a-mx+21)/6),j=Math.floor((my-b+21)/6)
  const ink=id>=0&&id<16&&i>=0&&i<7&&j>=0&&j<7&&black(id,i,j)
  const t=(y*width+x)*4
  data[t]=data[t+1]=data[t+2]=(ink?20:224)-y/14+(x*13+y*7)%12
  data[t+3]=255
 }
 return {width,height,data}
}
for(const angle of [0,.16,Math.PI/2,Math.PI,4.62])test('recover rotated target '+angle,()=>{
 const frame=capture(angle,.45)
 const tags=detect(frame)
 assert.equal(tags.length,16)
 const model=calibrate(tags,1280,720)
 assert.ok(model.rms<1)
 const [u,v]=project(model,200,207.5)
 assert.ok(Math.hypot(u-640,v-360)<1)
 const out={width:800,height:830,data:new Uint8ClampedArray(800*830*4)}
 rectify(frame,model,out)
 for(let id=0;id<16;id++){
  const [x,y]=centre(id)
  for(let i=0;i<7;i++)for(let j=0;j<7;j++){
   const off=4*((415-y+6*(j-3))*2*800+2*(x+6*(i-3)))
   assert.equal(out.data[off]<100,black(id,i,j))
  }
 }
})
test('reject missing corners, wrong scale, shifted markers and changed resolution',()=>{
 const frame=capture(0,0),tags=detect(frame)
 assert.throws(()=>calibrate(tags.filter(t=>t.id!==0),1280,720),/corner/)
 const model=calibrate(tags,1280,720)
 assert.throws(()=>rectify({...frame,width:640},model,{}),/resolution/)
 const bad=structuredClone(tags)
 bad[0].q[0][0]+=18
 assert.throws(()=>calibrate(bad,1280,720))
 tags[4].pixel[0]+=9
 assert.throws(()=>calibrate(tags,1280,720))
})
test('vector outputs',()=>{
 assert.match(svg(),/400mm.*415mm/)
 assert.equal(tiles().match(/\/Type \/Page /g).length,4)
})

import {register} from '../desktop/ui/registration.mjs'
test('Registration preserves size and holds C out of the fit',()=>{
 const marks=[[10,10,90,20],[40,10,90,50],[10,40,60.1,20]]
 const r=register(marks,.2)
 assert.equal(r.degrees,90)
 assert.deepEqual(r.map(10,40),[60,20])
 assert.ok(r.ok)
 assert.ok(!register(marks,.05).ok)
 assert.throws(()=>register([...marks.slice(0,2),[10,40,120,20]],.2),/orientation/)
 assert.throws(()=>register([...marks.slice(0,2),[20,10,90,30]],.2),/Spread/)
 assert.throws(()=>register([marks[0],marks[0],marks[2]],.2),/Spread/)
 assert.ok(!register([marks[0],[40,10,90,55],marks[2]],.2).ok)
})

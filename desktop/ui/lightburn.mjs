import {geometry} from './draw-geometry.mjs'
import {newLayer,freshId,validateProject,worldPoint} from './project.mjs'
import {groupBounds,translate} from './layout.mjs'
const identity=[1,0,0,1,0,0]
const colors=['#222222','#0000ff','#ff0000','#00e000','#e0e000','#ff8000','#00e0e0','#ff00ff']
function compose([a,b,c,d,e,f],[u,v,w,x,y,z]){
 return [a*u+c*v,b*u+d*v,a*w+c*x,b*w+d*x,a*y+c*z+e,b*y+d*z+f]
}
const child=(e,name)=>Array.from(e.children).find(n=>n.tagName===name)
const val=(e,key)=>child(e,key)?.getAttribute('Value')
const yes=s=>/^(true|1)$/i.test(s)
function number(s){
 if(typeof s!=='string'||!s.trim()||!Number.isFinite(+s)||Math.abs(+s)>1e7)throw Error('Missing or invalid coordinate.')
 return +s
}
function vertex(x,y,h){
 const v={x:number(x),y:number(y)}
 for(const [id,key] of [['c0','out'],['c1','in']]){
  const a=h[id+'x'],b=h[id+'y']
  if(b===undefined&&(a===undefined||+a===1))continue
  v[key]={x:a===undefined?v.x:number(a),y:b===undefined?v.y:number(b)}
 }
 return v
}
function vertices(text){
 const parts=text.trim().split('V')
 if(parts.shift()!==''||parts.length>100000)throw Error('Unsupported vertex list.')
 return parts.map(part=>{
  const [coords,...handles]=part.replace(/S\s*$/,'').split(/(c[01][xy])/)
  const h={}
  for(let i=0;i<handles.length;i+=2)h[handles[i]]=handles[i+1]
  const xy=coords.trim().split(/\s+/)
  if(xy.length!==2)throw Error('Invalid vertex.')
  return vertex(xy[0],xy[1],h)
 })
}
function edges(text,n){
 const s=text.trim()
 if(['LineClosed','LineOpen'].includes(s))return Array.from({length:n-(s==='LineOpen'?1:0)},(_,i)=>['L',i,(i+1)%n])
 const parts=s.split(/([LB])/),result=[]
 if(parts.shift()!==''||parts.length>200000)throw Error('Unsupported primitive list.')
 for(let i=0;i<parts.length;i+=2){
  const pair=parts[i+1].trim().split(/\s+/)
  if(pair.length!==2)throw Error('Invalid primitive.')
  result.push([parts[i],...pair.map(number)])
 }
 return result
}
function chains(v,links){
 let start,last,nodes=[]
 const out=[]
 function finish(){
  if(!nodes.length)return
  const closed=last===start
  if(closed){
   const end=nodes.pop()
   if(end.in)nodes[0].in=end.in
  }
  out.push({kind:'Path',nodes,closed})
  nodes=[]
 }
 for(const [kind,a,b] of links){
  if(!v[a]||!v[b]||!['B','L'].includes(kind))throw Error('Unknown path reference.')
  if(a!==last||last===start)finish()
  if(!nodes.length){start=a;nodes.push({x:v[a].x,y:v[a].y})}
  const end={x:v[b].x,y:v[b].y}
  if(kind==='B'){
   if(v[a].out)nodes.at(-1).out=v[a].out
   if(v[b].in)end.in=v[b].in
  }
  nodes.push(end);last=b
 }
 finish()
 if(!out.length)throw Error('Empty path.')
 return out
}

export function parseLightBurn(text){
 if(text.length>8000000||/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text))throw Error('Unsupported XML declarations or file over 8 MB.')
 const doc=new DOMParser().parseFromString(text,'application/xml'),root=doc.documentElement
 if(root.tagName!=='LightBurnProject'||doc.querySelector('parsererror'))throw Error('Expected a LightBurn project.')
 const format=root.getAttribute('FormatVersion')||'0'
 if(!['0','1'].includes(format))throw Error('Unknown LightBurn format version.')
 const layers=new Map(),groups=[],warnings=new Map(),verticesById=new Map(),edgesById=new Map()
 const output=new Map()
 let partial=false
 const warn=(s,loss=true)=>{
  if(loss)partial=true
  warnings.set(s,(warnings.get(s)||0)+1)
 }
 function layer(id){
  if(!/^\d{1,2}$/.test(id))throw Error('Unknown layer index.')
  if(!layers.has(id)){
   const l=newLayer('C'+id.padStart(2,'0'),+id)
   if(colors[id])l.color=colors[id]
   l.include=false
   layers.set(id,l)
  }
  return layers.get(id)
 }
 for(const el of root.children){
  if(!['CutSetting','CutSetting_Img'].includes(el.tagName))continue
  const id=val(el,'index'),l=layer(id)
  const name=val(el,'name')?.trim()
  if(name)l.name=name.slice(0,80)
  l.visible=!yes(val(el,'hide'))
  const flag=val(el,'doOutput')
  const state=/^(false|0)$/i.test(flag)?'off':yes(flag)?'on':'unspecified'
  output.set(l.id,state)
  if(state==='off')warn('Source output disabled on '+l.name,false)
  if(el.querySelector('SubLayer,SubLayerSetting,subname'))warn('Sub-layer settings omitted')
 }
 function paths(e){
  const verts=child(e,'VertList'),prim=child(e,'PrimList')
  const vi=e.getAttribute('VertID'),pi=e.getAttribute('PrimID')
  let v=verts?vertices(verts.textContent):verticesById.get(vi)
  let p=prim?prim.textContent:edgesById.get(pi)
  if(!v&&child(e,'V')){
   v=Array.from(e.children).filter(el=>el.tagName==='V').map(el=>vertex(el.getAttribute('vx'),el.getAttribute('vy'),Object.fromEntries(Array.from(el.attributes,a=>[a.name,a.value]))))
   p=Array.from(e.children).filter(el=>el.tagName==='P').map(el=>[el.getAttribute('T'),number(el.getAttribute('p0')),number(el.getAttribute('p1'))])
  }
  if(!v||!p)throw Error('Missing shared path definition.')
  if(vi!==null)verticesById.set(vi,v)
  if(pi!==null)edgesById.set(pi,p)
  return chains(v,typeof p==='string'?edges(p,v.length):p)
 }
 let count=0,work=0
 function visit(e,parent,depth,inherited){
  if(depth>32||++count>15000)throw Error('Too many nested shapes.')
  const type=e.getAttribute('Type'),id=e.getAttribute('CutIndex')??inherited
  const raw=child(e,'XForm')?.textContent.trim()
  if(child(e,'XForm')&&!raw)throw Error('Empty shape transform.')
  const local=raw?raw.split(/\s+/).map(number):identity
  if(local.length!==6)throw Error('Invalid shape transform.')
  const m=compose(parent,local)
  if(m.some(n=>!Number.isFinite(n))||m[0]*m[3]===m[1]*m[2])throw Error('Invalid or collapsed shape transform.')
  if(e.hasAttribute('MaskID')||e.hasAttribute('UsedByID')){warn('Masked object skipped');return}
  if(type==='Group'){
   if(!child(e,'Children')&&!child(e,'Shape'))warn('Empty or unsupported group skipped')
   const container=child(e,'Children')||e
   for(const sub of container.children)if(sub.tagName==='Shape')visit(sub,m,depth+1,id)
   return
  }
  if(type==='Text'){
   const backup=child(e,'BackupPath')
   if(!backup||backup.getAttribute('Type')!=='Path'){warn('Text without backup outlines skipped');return}
   warn('Text converted to backup outlines')
   visit(backup,parent,depth+1,id);return
  }
  const size=k=>number(e.getAttribute(k))
  let shapes
  if(type==='Rect'){
   const width=size('W'),height=size('H'),r=e.hasAttribute('Cr')?size('Cr'):0
   shapes=[{kind:'Rectangle',x:-width/2,y:-height/2,width,height,style:'Round',bl:r,br:r,tl:r,tr:r}]
  }else if(type==='Ellipse'){
   shapes=[{kind:'Ellipse',x:0,y:0,width:2*size('Rx'),height:2*size('Ry')}]
  }else if(type==='Path')shapes=paths(e)
  else{warn((type||'Unknown').slice(0,40)+' skipped');return}
  const l=layer(id??'0')
  for(const s of shapes){
   if((work+=s.nodes?.length||1)>150000)throw Error('Too many source vertices.')
   const draw=geometry(s)[0]
   if((work+=draw.points.length)>300000||groups.length>=10000)throw Error('Project is too detailed.')
   groups.push({id:freshId(),name:s.kind,layerId:l.id,shape:s,dx:0,dy:0,repairTolerance:0,
    items:[{index:-1,dx:m[4],dy:m[5],matrix:m.slice(0,4),draw}]})
  }
 }
 for(const e of root.children)if(e.tagName==='Shape')visit(e,identity,0,null)
 if(!groups.length)throw Error('No supported vector outlines. '+[...warnings.keys()].join(', '))
 if(root.querySelector('Array,ArraySetting,VariableText > Variable'))warn('Array or variable data omitted')
 const layout=validateProject({version:5,layers:[...layers.values()],groups},{paths:[]})
 return {layout,partial,output,warnings:[...warnings].map(([message,n])=>n+' × '+message),
  flipX:yes(root.getAttribute('MirrorX')),flipY:yes(root.getAttribute('MirrorY'))}
}

export function installLightBurn(fileAction,bed){
 const dialog=document.createElement('dialog')
 dialog.id='lbReview';dialog.className='tool-dialog'
 dialog.innerHTML=`<div class="dialog-heading"><h2>LightBurn import</h2><button id="lbCancel">Cancel</button></div>
 <input id="lbFile" type="file" accept=".lbrn2,.lbrn">
 <p id="lbInfo"></p><div class="compact-row"><label><input id="lbFlipX" type="checkbox">Mirror X</label><label><input id="lbFlipY" type="checkbox">Mirror Y</label></div>
 <label>Artwork position <select id="lbPosition"><option value="origin">Move to lower left</option><option value="source">Keep source XY</option><option value="center">Center on bed</option></select></label>
 <details><summary>Source layers and output</summary><div id="lbLayers"></div></details>
 <canvas id="lbPreview" width="900" height="420" aria-label="Imported geometry"></canvas>
 <p id="lbBounds"></p><p id="lbWarnings"></p>
 <p>Verify orientation and dimensions. Groups become separate shapes. Colors are approximate. Machine settings, sub-layers, power and speed are omitted. All output starts off.</p>
 <label id="lbAcknowledge" hidden><input type="checkbox" id="lbAccept"> I reviewed the conversion losses. Import supported outlines only.</label>
 <button id="lbConfirm"  class="primary" disabled>Create new study</button>`
 const button=document.createElement('button');button.id='importLightBurn';button.hidden=true
 document.body.append(button,dialog)
 const $=id=>dialog.querySelector('#'+id)
 let source,layout,revision=0
 function clear(){
  $('lbAccept').checked=false;$('lbAcknowledge').hidden=true;$('lbPosition').value='origin'
  source=layout=null;$('lbConfirm').disabled=true;$('lbPreview').width=900
  $('lbLayers').textContent=$('lbWarnings').textContent=$('lbBounds').textContent=$('lbInfo').textContent=''
 }
 function review(){
  if(!source)return
  layout=structuredClone(source.layout)
  const b=groupBounds({},layout.groups)
  for(const g of layout.groups){
   const i=g.items[0]
   if($('lbFlipX').checked){i.matrix[0]*=-1;i.matrix[2]*=-1;i.dx=b.minX+b.maxX-i.dx}
   if($('lbFlipY').checked){i.matrix[1]*=-1;i.matrix[3]*=-1;i.dy=b.minY+b.maxY-i.dy}
  }

  const w=b.maxX-b.minX,h=b.maxY-b.minY,scale=Math.min(850/(w||.01),370/(h||.01))
  const mode=$('lbPosition').value
  const x=mode==='source'?b.minX:mode==='center'?(bed.width-w)/2:0
  const y=mode==='source'?b.minY:mode==='center'?(bed.height-h)/2:0
  translate(layout.groups,x-b.minX,y-b.minY)
  const canvas=$('lbPreview'),ctx=canvas.getContext('2d')
  ctx.fillStyle='#38453e';ctx.fillRect(0,0,900,420)
  const layers=new Map(layout.layers.map(l=>[l.id,l]))
  for(const g of layout.groups){
   const i=g.items[0],l=layers.get(g.layerId)
   ctx.strokeStyle=l.color==='#222222'?'#ddd':l.color;ctx.lineWidth=2;ctx.beginPath()
   ctx.setLineDash(l.visible?[]:[6,5])
   for(const p of i.draw.points){
    const q=worldPoint(p,g,i)
    ctx.lineTo(450+(q.x-x-w/2)*scale,210-(q.y-y-h/2)*scale)
   }
   ctx.stroke()
  }
  const f=n=>n.toFixed(3)
  $('lbBounds').textContent='Source XY '+f(b.minX)+', '+f(b.minY)+' → '+f(x)+', '+f(y)+' mm · '+f(w)+' × '+f(h)+' mm'+(x<0||y<0||x+w>bed.width||y+h>bed.height?' · Outside selected bed':'')
  const counts=new Map()
  for(const g of layout.groups)counts.set(g.layerId,1+(counts.get(g.layerId)||0))
  $('lbLayers').replaceChildren(...layout.layers.map(l=>{
   const row=document.createElement('div')
   row.style.borderLeft='8px solid '+l.color
   row.textContent=l.name+' · '+(counts.get(l.id)||0)+' shapes · '+(l.visible?'visible':'hidden')+' · source output '+(source.output.get(l.id)||'unspecified')+' → off'
   return row
  }))
  $('lbWarnings').textContent=source.warnings.join(' · ')
  $('lbInfo').textContent=(source.partial?'Partial conversion · ':'Vector geometry · ')+layout.groups.length+(layout.groups.length===1?' shape · ':' shapes · ')+layout.layers.length+(layout.layers.length===1?' layer':' layers')+' · dashed outlines are hidden. Source mirror flags set the initial view.'
  $('lbAcknowledge').hidden=!source.partial
  $('lbConfirm').disabled=source.partial&&!$('lbAccept').checked
 }
 $('lbFile').onchange=async()=>{
  const token=++revision;clear()
  try{
   const file=$('lbFile').files[0]
   if(!file||file.size>8000000)throw Error('Choose a LightBurn file up to 8 MB.')
   const text=await file.text()
   if(token!==revision)return
   source=parseLightBurn(text)
   $('lbFlipX').checked=source.flipX;$('lbFlipY').checked=source.flipY
   review()
  }catch(e){clear();$('lbWarnings').textContent=e.message}
 }
 $('lbAccept').onchange=()=>{$('lbConfirm').disabled=!layout||source.partial&&!$('lbAccept').checked}
 $('lbPosition').onchange=$('lbFlipX').onchange=$('lbFlipY').onchange=review
 $('lbCancel').onclick=()=>dialog.close()
 $('lbConfirm').onclick=async()=>{
  if(!layout||source.partial&&!$('lbAccept').checked)return
  $('lbConfirm').disabled=true
  try{
   if(await fileAction('lightburn',layout))dialog.close()
   else if(document.getElementById('artworkError').textContent)$('lbWarnings').textContent=document.getElementById('artworkError').textContent
  }finally{$('lbConfirm').disabled=!layout||source.partial&&!$('lbAccept').checked}
 }
 dialog.onclose=()=>{revision++;clear();$('lbFile').value=''}
 button.onclick=()=>dialog.showModal()
}

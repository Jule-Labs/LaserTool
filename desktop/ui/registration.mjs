// A and B determine one rigid transform. C never influences the fit.
export function register(marks,tolerance){
 if(!(Number.isFinite(tolerance)&&tolerance>=.01&&tolerance<=3))throw Error('Choose a tolerance from 0.01 to 3 mm.')
 if(marks.length!==3||!marks.every(m=>m.length===4&&m.every(Number.isFinite)))throw Error('Enter all three pairs of coordinates.')
 const [a,b,c]=marks
 function basis(i){
  const x=b[i]-a[i],y=b[i+1]-a[i+1],length=Math.hypot(x,y)
  const height=(x*(c[i+1]-a[i+1])-y*(c[i]-a[i]))/length
  if(length<Math.max(1,10*tolerance)||Math.abs(height)<Math.max(.5,3*tolerance))
   throw Error('Spread A and B apart and choose C well away from their line.')
  return {length,height,angle:Math.atan2(y,x)}
 }
 const from=basis(0),to=basis(2)
 if(from.height*to.height<0)throw Error('Reversed orientation. Check mark labels or a mirrored part.')
 const angle=to.angle-from.angle,cos=Math.cos(angle),sin=Math.sin(angle)
 const x=(a[0]+b[0])/2,y=(a[1]+b[1])/2
 const dx=(a[2]+b[2])/2-cos*x+sin*y,dy=(a[3]+b[3])/2-sin*x-cos*y
 const map=(x,y)=>[cos*x-sin*y+dx,sin*x+cos*y+dy]
 const errors=marks.map(([x,y,u,v])=>{const [p,q]=map(x,y);return Math.hypot(p-u,q-v)})
 return {map,dx,dy,degrees:Math.atan2(sin,cos)*180/Math.PI,errors,ok:Math.max(...errors)<=tolerance+1e-10}
}

export function installRegistration({context,apply}){
 const dialog=document.createElement('dialog')
 dialog.className='tool-dialog';dialog.id='registration'
 dialog.innerHTML=`<div class="dialog-heading"><h2>Register selection</h2><button id="regClose">Cancel</button></div>
 <p>Use two widely spaced marks A and B for alignment and a third C for an independent check. All coordinates in mm from bottom left.</p>
 <div class="compact-row"><input id="regName" maxlength="48" aria-label="Fixture name" placeholder="Fixture name"><button id="regSave">Save drawing marks</button>
 <select id="regLoad" aria-label="Saved drawing marks"></select><button id="regForget">Forget</button></div>
 <div id="regPanel"><div><div class="regRow"><span></span><b>Drawing X</b><b>Drawing Y</b><b>Bed X</b><b>Bed Y</b></div>
 ${['A','B','C'].map((m,i)=>'<div class="regRow"><b>'+m+'</b>'+['Drawing X','Drawing Y','Bed X','Bed Y'].map((label,j)=>'<input type="number" step="any" id="mark'+i+j+'" aria-label="'+m+' '+label+'">').join('')+'</div>').join('')}
 <label>Tolerance (mm) <input id="regTol" type="number" min=".01" max="3" step=".01" value=".5"></label>
 <p id="regGuide"></p><p id="regResult" role="status"></p></div>
 <div><canvas id="regMap" width="800" height="830" aria-label="Bed marks and proposed placement"></canvas></div></div>
 <label id="regSwitch"><input type="checkbox" id="regAbsolute"> Switch the entire study to absolute bed placement</label>
 <p class="muted">Only selected artwork moves. Verify the placement of all layers in Preview.</p>
 <button id="regApply" class="primary" disabled>Apply alignment</button>`
 document.body.append(dialog)
 const $=id=>dialog.querySelector('#'+id)
 const canvas=$('regMap'),g=canvas.getContext('2d')
 const field=(i,j)=>$('mark'+i+j)
 const inputs=Array.from({length:3},(_,i)=>Array.from({length:4},(_,j)=>field(i,j)))
 const read=()=>inputs.map(row=>row.map(f=>f.valueAsNumber))
 const msg=s=>$('regResult').textContent=s
 let state,next,fixtures,key
 function options(){
  $('regLoad').replaceChildren(new Option('Load fixture…',''),...fixtures.map(({name},i)=>new Option(name,String(i))))
 }
 function save(list){
  try{localStorage.setItem(key,JSON.stringify(list));fixtures=list;options();return true}
  catch{msg('Unable to save fixtures on this computer.');return false}
 }
 $('regSave').onclick=()=>{
  const name=$('regName').value.trim(),points=read().map(row=>row.slice(0,2))
  if(!name||!points.flat().every(Number.isFinite))return msg('Enter a fixture name and three drawing marks.')
  if(fixtures.some(f=>f.name===name)||fixtures.length>=50)return msg('Use a new name or forget an existing fixture. Limit 50.')
  if(save([...fixtures,{name,points}]))msg('Saved drawing marks only. Measure bed marks for every setup.')
 }
 $('regForget').onclick=()=>{
  const index=$('regLoad').value
  if(index!=='')save(fixtures.filter((_,i)=>String(i)!==index))
 }
 function fill(points){
  inputs.forEach((row,i)=>row.forEach((f,j)=>f.value=points[i][j]??''))
  next=0;update()
 }
 $('regLoad').onchange=()=>{
  const f=fixtures[$('regLoad').value]
  if(f){$('regName').value=f.name;fill(f.points)}
 }
 function paint(marks,fit){
  const {width,height,photo,lines}=state
  const X=x=>800*x/width,Y=y=>830*(1-y/height)
  g.fillStyle='#192934';g.fillRect(0,0,800,830)
  if(photo)g.drawImage(photo,0,0,800,830)
  if(fit){
   g.strokeStyle=fit.ok?'#68ffce':'#ffb989';g.lineWidth=3;g.beginPath()
   for(const line of lines){
    line.forEach(({x,y},i)=>{const [u,v]=fit.map(x,y);if(i)g.lineTo(X(u),Y(v));else g.moveTo(X(u),Y(v))})
   }
   g.stroke()
  }
  g.font='bold 34px sans-serif'
  marks.forEach(([,,x,y],i)=>{
   if(!Number.isFinite(x+y))return
   g.fillStyle='#ffcb59';g.fillRect(X(x)-15,Y(y)-2,30,4);g.fillRect(X(x)-2,Y(y)-15,4,30)
   g.fillText('ABC'[i],X(x)+12,Y(y)-8)
  })
 }
 function update(){
  $('regApply').disabled=true
  const marks=read()
  $('regGuide').textContent=state.photo?'Click snapshot for '+ 'ABC'[next]+'. Click a bed field to pick that mark again.':'Enter measured bed coordinates. A calibrated snapshot also allows point picking.'
  let fit
  try{
   if(marks.some(([,,x,y])=>x<0||y<0||x>state.width||y>state.height))throw Error('Bed marks must be inside the bed.')
   fit=register(marks,$('regTol').valueAsNumber)
   const errors=fit.errors.map((e,i)=>'ABC'[i]+' '+e.toFixed(3)).join(' · ')
   const summary=fit.degrees.toFixed(3)+'° · Errors (mm) '+errors
   if(!fit.ok)throw Error(summary+' · Outside tolerance.')
   if(state.photo&&Date.now()-state.captured>300000)throw Error('Snapshot expired. Capture a new image.')
   if(state.lines.some(l=>l.some(({x,y})=>{const [u,v]=fit.map(x,y);return u< -1e-7||u>state.width+1e-7||v< -1e-7||v>state.height+1e-7})))throw Error('Aligned artwork extends past the bed.')
   msg(summary)
   $('regApply').disabled=state.relative&&!$('regAbsolute').checked
   return fit
  }catch(e){msg(e.message)}
  finally{paint(marks,fit)}
 }
 inputs.forEach((row,i)=>row.slice(2).forEach(f=>f.onfocus=()=>{next=i;update()}))
 canvas.onclick=e=>{
  if(!state.photo)return
  const r=canvas.getBoundingClientRect()
  field(next,2).value=((e.clientX-r.left)*state.width/r.width).toFixed(3)
  field(next,3).value=((r.bottom-e.clientY)*state.height/r.height).toFixed(3)
  next=(next+1)%3;update()
 }
 dialog.oninput=e=>{if(!['regLoad','regName'].includes(e.target.id))update()}
 $('regApply').onclick=()=>{
  const fit=update()
  if($('regApply').disabled)return
  try{apply(state,fit);dialog.close()}catch(e){msg(e.message);$('regApply').disabled=true}
 }
 $('regClose').onclick=()=>dialog.close()
 dialog.onclose=()=>{state=null;g.clearRect(0,0,800,830)}
 return ()=>{
  state=context()
  key=JSON.stringify(['registration-v1',state.machine,state.width,state.height])
  fixtures=[]
  try{
   const data=JSON.parse(localStorage.getItem(key))
   if(Array.isArray(data))fixtures=data.filter(f=>typeof f?.name==='string'&&Array.isArray(f.points)&&f.points.length===3&&f.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))).slice(0,50)
  }catch{}
  options();$('regName').value='';$('regSwitch').hidden=!state.relative;$('regAbsolute').checked=false
  const {minX,minY,maxX,maxY}=state.bounds
  fill([[minX,minY],[maxX,minY],[minX,maxY]])
  dialog.showModal()
 }
}

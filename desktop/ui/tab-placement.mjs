export function tabPlacement(panel,preview,operation){
 const $=id=>document.getElementById(id)
 const box=document.createElement('div')
 box.innerHTML=`<label>Placement <select id="tabMode"><option value="auto">Automatic</option><option value="manual">Manual · along travel</option></select></label>
 <div id="tabManual" hidden><label>Gap centres · % from start<input id="tabPositions" placeholder="10 40 85" autocomplete="off"></label>
 <div class="compact-row"><button id="tabInspect">Load contours</button><select id="tabLoop" aria-label="Outer loop"></select><button id="tabClear">Clear</button></div>
 <canvas id="tabMap" width="800" height="360" hidden aria-label="Compensated contour with start and tab positions"></canvas>
 <p class="small-note" id="tabHelp"></p></div>`
 panel.append(box)
 const count=$('tabCount'),width=$('tabWidth'),manual=$('tabManual'),list=$('tabPositions'),select=$('tabLoop'),canvas=$('tabMap')
 const ctx=canvas.getContext('2d')
 let loops=[],segments=[],perimeter=0,token=0
 function positions(){
  const values=list.value.trim().split(/[ ,]+/).filter(Boolean).map(Number).sort((a,b)=>a-b)
  if(values.length>64||values.some((v,i)=>!Number.isFinite(v)||v<=0||v>=100||v===values[i-1]))throw Error('Use up to 64 distinct percentages between 0 and 100.')
  return values
 }
 function paint(){
  const points=loops[select.selectedIndex]?.points
  canvas.hidden=!points
  if(!points)return
  let left=Infinity,right=-Infinity,top=-Infinity,bottom=Infinity
  for(const p of points){
   left=Math.min(left,p.x);right=Math.max(right,p.x);top=Math.max(top,p.y);bottom=Math.min(bottom,p.y)
  }
  const scale=Math.min(740/(right-left),300/(top-bottom))
  const map=p=>({x:400+(p.x-(left+right)/2)*scale,y:180-(p.y-(top+bottom)/2)*scale})
  ctx.fillStyle='#11221e';ctx.fillRect(0,0,800,360)
  segments=[];perimeter=0;ctx.lineWidth=3;ctx.strokeStyle='#9cdbbc';ctx.beginPath()
  let a=map(points[0])
  ctx.moveTo(a.x,a.y)
  for(const p of points.slice(1)){
   const b=map(p),len=Math.hypot(b.x-a.x,b.y-a.y)
   ctx.lineTo(b.x,b.y)
   if(len)segments.push({a,b,len,start:perimeter})
   perimeter+=len;a=b
  }
  ctx.stroke()
  const at=(s,t)=>({x:s.a.x+(s.b.x-s.a.x)*t,y:s.a.y+(s.b.y-s.a.y)*t})
  const first=segments[0]
  if(!first)return
  ctx.save();ctx.translate(first.a.x,first.a.y);ctx.rotate(Math.atan2(first.b.y-first.a.y,first.b.x-first.a.x))
  ctx.fillStyle='#62d6ff';ctx.beginPath();ctx.moveTo(20,0);ctx.lineTo(-5,-10);ctx.lineTo(-5,10);ctx.fill();ctx.restore()
  try{
   for(const v of positions()){
    const s=segments.find(z=>z.start+z.len>=v*perimeter/100)||segments.at(-1)
    const p=at(s,(v*perimeter/100-s.start)/s.len)
    ctx.fillStyle='#ffc358';ctx.beginPath();ctx.arc(p.x,p.y,8,0,2*Math.PI);ctx.fill()
   }
   $('tabHelp').textContent=(perimeter/scale).toFixed(2)+' mm loop · blue starts travel. Click the line to add a centre or click a gold mark to remove it. Percentages apply to every outer loop. Preview checks corners and actual gap lengths.'
  }catch(e){$('tabHelp').textContent=e.message}
 }
 function reset(){
  token++;loops=[];select.replaceChildren();canvas.hidden=true
  $('tabHelp').textContent='Load the compensated contours to place tabs or type percentages separated by spaces. Check positions after reversing travel.'
 }
 function sync(){
  const enabled=$('tabMode').value==='manual'
  count.disabled=enabled;manual.hidden=!enabled;width.disabled=!enabled&&count.valueAsNumber===0
  if(enabled){try{count.value=positions().length}catch{count.value=''}}
  paint()
 }
 $('tabMode').onchange=sync;count.oninput=sync;list.oninput=sync;select.onchange=paint
 $('tabClear').onclick=()=>{list.value='';sync()}
 canvas.onclick=e=>{
  try{
   const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)*800/r.width,y=(e.clientY-r.top)*360/r.height
   let best=18,value
   for(const {a,b,len,start} of segments){
    const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/(len*len)))
    const d=Math.hypot(a.x+dx*t-x,a.y+dy*t-y)
    if(d<best){best=d;value=(start+len*t)*100/perimeter}
   }
   if(value===undefined)return
   const values=positions(),i=values.findIndex(v=>Math.abs(v-value)*perimeter/100<10)
   if(i>=0)values.splice(i,1)
   else values.push(+value.toFixed(5))
   list.value=values.sort((a,b)=>a-b).join(' ');sync()
  }catch(error){$('tabHelp').textContent=error.message}
 }
 $('tabInspect').onclick=async()=>{
  reset();const id=token
  try{
   const result=await preview(operation())
   if(token!==id)return
   loops=result.paths.filter(p=>p.kind==='line'&&p.closed&&!p.hole)
   if(!loops.length)throw Error(result.diagnostics.find(d=>d.level==='error')?.message||'No closed outer loops.')
   select.replaceChildren(...loops.map((_,i)=>new Option('Loop '+(i+1),String(i))))
   paint()
   canvas.scrollIntoView({block:'center'})
  }catch(error){if(id===token)$('tabHelp').textContent=error.message}
 }
 $('operationDialog').addEventListener('input',e=>{if(!panel.contains(e.target))reset()})
 return {
  write(tabs){
   reset();$('tabMode').value=tabs?.positions?'manual':'auto'
   list.value=tabs?.positions?.join(' ')||''
   count.value=tabs?.count??0;width.value=tabs?.width??1;sync()
  },
  read(){
   if($('tabMode').value==='auto')return count.valueAsNumber===0?undefined:{count:count.valueAsNumber,width:width.valueAsNumber}
   const values=positions()
   if(!values.length)throw Error('Place at least one tab or choose Automatic and set the count to zero.')
   return {count:values.length,width:width.valueAsNumber,positions:values}
  }
 }
}

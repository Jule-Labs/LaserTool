import {stockPoints,stockFromPoints,parseStockPoints} from './stock.mjs';
export function installStockEditor(getStock,apply,bed){
 const $=id=>document.getElementById(id),dialog=$('stockDialog');
 const body=document.createElement('section');
 body.innerHTML=`<h3>Irregular offcut</h3><p class="small-note muted">Enter the measured perimeter in order, or click the sketch to add corners on a 1 mm grid. The final edge closes automatically. One outline, up to 64 corners; internal holes are not supported.</p><div class="stock-editor-grid"><div><label for="stockSketch">Workspace</label><canvas id="stockSketch" aria-label="Draw stock outline on a one millimetre grid"></canvas><div class="compact-row"><button id="clearStockSketch">Start new outline</button><button id="undoStockPoint">Remove last corner</button></div></div><div><label for="stockOutline">Corners: X, Y in mm</label><textarea id="stockOutline" rows="10" spellcheck="false" maxlength="4000"></textarea><button id="applyStockOutline" class="primary">Apply offcut outline</button><p id="stockEditError" class="error" role="alert"></p><p id="stockSummary" class="small-note muted"></p></div></div>`;
 dialog.insertBefore(body,dialog.querySelector('.dialog-error'));
 const canvas=$('stockSketch'),ctx=canvas.getContext('2d');let scale=1,ox=0,oy=0;
 function draw(){
  const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
  const dpr=window.devicePixelRatio;canvas.width=w*dpr;canvas.height=h*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);
  document.querySelector('label[for="stockSketch"]').textContent='Workspace · '+bed.width+' × '+bed.height+' mm';
  const step=Math.max(bed.width,bed.height)<=160?10:50;
  scale=Math.min((w-28)/bed.width,(h-28)/bed.height);ox=(w-bed.width*scale)/2;oy=(h+bed.height*scale)/2;
  ctx.clearRect(0,0,w,h);ctx.strokeStyle='#30473a';ctx.lineWidth=1;ctx.beginPath();
  for(let x=0;x<=bed.width;x+=step){ctx.moveTo(ox+x*scale,oy);ctx.lineTo(ox+x*scale,oy-bed.height*scale);}
  for(let y=0;y<=bed.height;y+=step){ctx.moveTo(ox,oy-y*scale);ctx.lineTo(ox+bed.width*scale,oy-y*scale);}ctx.stroke();
  let pts=[];try{pts=parseStockPoints($('stockOutline').value);}catch{return;}
  if(pts.length>64)return;
  ctx.beginPath();for(const [i,p]of pts.entries()){const x=ox+p.x*scale,y=oy-p.y*scale;i?ctx.lineTo(x,y):ctx.moveTo(x,y);}if(pts.length>2)ctx.closePath();ctx.fillStyle='#d8bd7820';ctx.fill();ctx.strokeStyle='#d8bd78';ctx.stroke();
  ctx.fillStyle='#f8df9f';for(const p of pts){ctx.beginPath();ctx.arc(ox+p.x*scale,oy-p.y*scale,3,0,2*Math.PI);ctx.fill();}
 }
 function reset(){const s=getStock();$('stockOutline').value=stockPoints(s).map(p=>`${Number(p.x.toFixed(6))}, ${Number(p.y.toFixed(6))}`).join('\n');$('stockEditError').textContent='';$('stockSummary').textContent=`${s.outline?'Irregular outline':'Rectangle'} · ${s.width.toFixed(2)} × ${s.height.toFixed(2)} mm${s.enabled?'':' · stock checking off'}`;requestAnimationFrame(draw);}
 window.addEventListener('tools-opening',e=>{if(e.detail==='stockDialog')reset();});
 $('stockOutline').oninput=()=>{$('stockEditError').textContent='';draw();};
 $('clearStockSketch').onclick=()=>{$('stockOutline').value='';$('stockEditError').textContent='';draw();};
 $('undoStockPoint').onclick=()=>{$('stockOutline').value=$('stockOutline').value.trim().split('\n').slice(0,-1).join('\n');draw();};
 canvas.onclick=e=>{if(e.button!==0)return;const rect=canvas.getBoundingClientRect(),x=Math.round((e.clientX-rect.left-ox)/scale),y=Math.round((oy-e.clientY+rect.top)/scale);if(x<0||y<0||x>bed.width||y>bed.height)return;const old=$('stockOutline').value.trim();if(old&&old.split('\n').length>=64){$('stockEditError').textContent='Maximum 64 corners.';return;}$('stockOutline').value=(old?old+'\n':'')+`${x}, ${y}`;draw();};
 $('applyStockOutline').onclick=()=>{try{const stock=stockFromPoints(parseStockPoints($('stockOutline').value),$('stockEnabled').checked);if(apply(stock))reset();}catch(e){$('stockEditError').textContent=e.message;}};
 $('stockEnabled').onchange=()=>{apply({...getStock(),enabled:$('stockEnabled').checked});$('stockSummary').textContent=getStock().enabled?'Stock checking enabled.':'Stock checking disabled.';};
 $('applyStock').addEventListener('click',()=>{if(!$('artworkError').textContent)reset();});
 new ResizeObserver(draw).observe(canvas);
}

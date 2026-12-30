import {installHandoff} from './handoff.mjs'
import {installMCP} from './mcp-editor.mjs'
import {paintImage} from './study-image.mjs'
import {installVariants} from './variants.mjs'
import {installLightBurn} from './lightburn.mjs'
import {installRegistration} from './registration.mjs'
import {installBedCamera} from './bed-camera.mjs'
import {workshop} from './workshop.mjs';
import {drawing} from './drawing.mjs';
import {installRaster} from './raster-editor.mjs'
import {installRelief} from './relief.mjs';
import {installLayers} from './layer-table.mjs';
import {installPosts} from './posts.mjs';
import {installMiyachi} from './miyachi-ui.mjs';
import {installMaterialTests} from './material-test-ui.mjs';
import {drawDiagnostic} from './diagnostics.mjs';
import { stockPoints } from './stock.mjs';
import { installStockEditor } from './stock-editor.mjs';
import { cutSummary } from './kerf.mjs';
import { installOperationEditor } from './operation-editor.mjs';
import { installMaterialLibrary } from './material-library.mjs';
import { installNesting } from './nesting-ui.mjs';
import { groupBounds, contains, outsideBed, placement, translate } from './layout.mjs';
import { validateProject, freshId, newLayer, worldPoint, rotateGroups, scaleGroups } from './project.mjs';
import { arrangeOnBed } from './packing.mjs';
import { installLab } from './lab.mjs';
import { previewUI } from './preview.mjs';
// Editor and immutable plan UI. Only a private simulator may receive output.
(() => {
const $ = id => document.getElementById(id), canvas = $('bed'), ctx = canvas.getContext('2d');
const bed = { width: 400, height: 415 };
let doc = {paths:[],warnings:[]};
let layout = validateProject({version:5,layers:[newLayer('Artwork')],groups:[]},doc);
let activeLayerId = layout.layers[0].id;
let tree,studio, posts, lab, nesting, operationEditor, materialLibrary, materialTests;
const layer = g => layout.layers.find(l => l.id === g.layerId);
const editable = g => !g.hidden&&!g.locked&&layer(g).visible && !layer(g).locked;
const visibleGroups = () => layout.groups.filter(g => !g.hidden&&layer(g).visible);
const editableSelection = () => new Set(layout.groups.flatMap((g,i) => editable(g) ? [i] : []));
let reviewedProfile;
const preview = previewUI(() => layout, () => imported && !fileBusy && !labActive, value => { fileBusy=value; refresh(); }, navigateDiagnostic,bed,()=>reviewedProfile);
let bedCamera,raster;
let diagnosticFocus=null,virtualHead=null;
window.addEventListener('rehearsal-position',({detail})=>{
 if(!detail&&!virtualHead)return
 if(detail&&virtualHead&&detail.position[0]===virtualHead.position[0]&&detail.position[1]===virtualHead.position[1]&&detail.power===virtualHead.power)return
 virtualHead=detail
 draw()
})
let baseline = null, recoveryTimer, labActive=false;
let example = false, imported = false, fileBusy = false, dirty = false, name = 'Untitled study';
let selected = new Set([0]), undo = [], redo = [], scale = 1, offset = { x: 0, y: 0 }, drag, view = 'bed';
const stateKey=()=>JSON.stringify({source:doc.sha256,layout});
const copy = value => structuredClone(value);
const remembered=new WeakMap();
function snapshot(value){
 remembered.set(value,{selected:new Set(selected),activeLayerId});
 return value;
}
const size = () => ({ w: canvas.clientWidth, h: canvas.clientHeight });
function paths(g) { return g.items.map(item => ({ path: (item.draw||doc.paths[item.index]), points: (item.draw||doc.paths[item.index]).points.map(p => worldPoint(p,g,item)) })); }
function bounds(groups) { return groupBounds(doc, groups); }
function selection() { return layout.groups.filter((_, i) => selected.has(i)); }
function setDirty(value) { dirty = value;
 if(example)name=layout.image||layout.groups.some(g=>g.items.some(i=>i.draw))?'Untitled study':'Example square';
 if (imported) window.laserTool.study('dirty', value).catch(showError); document.querySelector('.project').textContent = `${name}${dirty ? ' •' : ''}`;clearTimeout(recoveryTimer);if(value&&imported){$('recoveryStatus').textContent='Recovery pending';recoveryTimer=setTimeout(saveRecovery,600);}else $('recoveryStatus').textContent='Saved changes need no recovery snapshot'; }
function showError(error) { $('artworkError').textContent = error.message || String(error); }
function commit() {
 if(example)document.querySelector('.project').title='Editable example'
 $('placementStatus').textContent=layout.groups.length?'Drawing in millimetres · '+layout.groups.length+' part(s) · ⌘K for tools':'Draw on the canvas or import SVG or DXF artwork.';
 clearDiagnosticFocus(); lab?.invalidate(); preview.invalidate(); setDirty(stateKey() !== baseline); refresh(); }
function edit(fn) {
  if (!imported || fileBusy || labActive) return;
  const before = snapshot(copy(layout)), previousSelection = new Set(selected);
  try { fn(); layout = validateProject(layout,doc); } catch (error) { layout = before; selected = previousSelection; showError(error); refresh(); return; }
  $('artworkError').textContent = '';
  if (JSON.stringify(layout) === JSON.stringify(before)) { refresh(); return; }
  undo.push(before); if (undo.length > 50) undo.shift(); redo = [];
  $('artworkError').textContent = ''; commit();
}
function fitBounds(b) {
  if (![b.minX,b.minY,b.maxX,b.maxY].every(Number.isFinite)) b={minX:0,minY:0,maxX:bed.width,maxY:bed.height};
  const { w, h } = size(); scale = Math.min((w - 80) / Math.max(1, b.maxX - b.minX), (h - 70) / Math.max(1, b.maxY - b.minY));
  scale = Math.max(.000001, Math.min(100, scale));
  offset = { x: w / 2 - (b.minX + b.maxX) / 2 * scale, y: h / 2 + (b.minY + b.maxY) / 2 * scale }; draw();
}
function fit() { view = 'bed'; fitBounds({ minX: 0, minY: 0, maxX: bed.width, maxY: bed.height }); }
function visualBounds(){
 const b=bounds(visibleGroups()),i=layout.image
 if(i){
  const {x,y,width}=i.config
  b.minX=Math.min(b.minX,x);b.minY=Math.min(b.minY,y)
  b.maxX=Math.max(b.maxX,x+width);b.maxY=Math.max(b.maxY,y+i.height)
 }
 return b
}
function fitArtwork() { view = 'artwork'; fitBounds(visualBounds()); }
function fitAll() {
  view = 'all'; const b = visualBounds();
  fitBounds({ minX: Math.min(0, b.minX), minY: Math.min(0, b.minY), maxX: Math.max(bed.width, b.maxX), maxY: Math.max(bed.height, b.maxY) });
}
function clearDiagnosticFocus(){diagnosticFocus=null;$('diagnosticFocus').hidden=true;}
$('clearDiagnosticFocus').onclick=()=>{clearDiagnosticFocus();draw();};
function navigateDiagnostic(d,shift,action){
  if(fileBusy||labActive)return;
  const t=d.target,groups=layout.groups.filter(g=>t.groupId?g.id===t.groupId:t.layerId&&g.layerId===t.layerId);
  if(t.layerId)activeLayerId=t.layerId;
  selected=new Set(layout.groups.flatMap((g,i)=>groups.includes(g)&&editable(g)?[i]:[]));
  const lines=groups.flatMap(g=>g.items.filter(item=>!t.sourceIndices?.length||t.sourceIndices.includes(item.index)).map(item=>(item.draw||doc.paths[item.index]).points.map(p=>worldPoint(p,g,item))));
  diagnosticFocus={paths:lines,points:(t.points||[]).map(p=>({x:p.x-shift[0],y:p.y-shift[1]}))};
  $('diagnosticFocus').hidden=false;
  $('diagnosticFocusText').textContent=d.message+(groups.some(g=>!editable(g))?' Hidden/locked artwork is highlighted for review; its editing flags are unchanged.':'');
  refresh();if(groups.length){view='diagnostic';fitBounds(bounds(groups));}
  if(action==='placement'){$('previewTab').click();$('placementMode').focus();}
  else if(action==='stock')$('openStockDialog').click();
  else if(action==='repair'&&selected.size){$('openTransformDialog').click();$('repairTolerance').focus();}
  else if(action==='operation'){$('layersTab').click();$('openOperationDialog').click();}
  else if(action==='layers'){$('layersTab').click();$('layerList').focus();}
  else canvas.focus();
}
function draw() {
  const { w, h } = size(), dpr = window.devicePixelRatio;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  const screen = p => ({ x: offset.x + p.x * scale, y: offset.y - p.y * scale });
  const origin = screen({ x: 0, y: bed.height }); ctx.fillStyle = '#1d2d25'; ctx.fillRect(origin.x, origin.y, bed.width * scale, bed.height * scale);
  bedCamera?.paint(ctx,origin,scale,layout.placement.mode)
  ctx.lineWidth = 1; ctx.strokeStyle = '#30473a'; ctx.beginPath();
  const grid=Math.max(bed.width,bed.height)<=160?10:50;
  for (let x = 0; x <= bed.width; x += grid) { const a = screen({ x, y: 0 }), b = screen({ x, y: bed.height }); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
  for (let y = 0; y <= bed.height; y += grid) { const a = screen({ x: 0, y }), b = screen({ x: bed.width, y }); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); } ctx.stroke();
  ctx.strokeStyle = '#6b8975'; ctx.strokeRect(origin.x, origin.y, bed.width * scale, bed.height * scale);
  if(layout.stock?.enabled){ctx.beginPath();stockPoints(layout.stock).forEach((q,i)=>{const p=screen(q);i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y);});ctx.closePath();ctx.fillStyle='#d8bd7810';ctx.fill();ctx.strokeStyle='#d8bd78';ctx.setLineDash([6,4]);ctx.stroke();ctx.setLineDash([]);}
  ctx.fillStyle = '#8ca995'; ctx.font = '10px sans-serif'; for (let x = 0; x <= bed.width; x += 2*grid) { const a = screen({ x, y: 0 }); ctx.fillText(String(x), a.x, a.y + 15); } for (let y = 2*grid; y <= bed.height; y += 2*grid) { const a = screen({ x: 0, y }); ctx.fillText(String(y), a.x - 28, a.y); }
  paintImage(ctx,screen,layout.image)
  layout.groups.forEach((g, i) => {
    if (g.hidden||!layer(g).visible) return;
    ctx.setLineDash(g.construction?[5,4]:[]);
    ctx.globalAlpha = g.locked||layer(g).locked ? .45 : 1;
    ctx.strokeStyle=g.construction?'#64ccff':selected.has(i) ? '#ecfff3' : layer(g).color; ctx.lineWidth = selected.has(i) ? 1.8 : 1.1;
    const between=paths(g)
    if(!g.construction&&['QR','Barcode','Text'].includes(g.shape?.kind)){
      ctx.save();ctx.fillStyle=ctx.strokeStyle;ctx.globalAlpha*=.45;ctx.beginPath()
      for(const {points} of between)points.forEach((p,j)=>{const a=screen(p);j?ctx.lineTo(a.x,a.y):ctx.moveTo(a.x,a.y)})
      ctx.fill('evenodd');ctx.restore()
    }
    for (const { points } of between) { ctx.beginPath(); points.forEach((p, j) => { const s = screen(p); if (j) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); }); ctx.stroke(); }
  });
  ctx.setLineDash([]); ctx.globalAlpha = 1;
  if(diagnosticFocus)drawDiagnostic(ctx,screen,diagnosticFocus);
  if (drag?.marquee) {
    ctx.fillStyle = '#b4edcb18'; ctx.strokeStyle = '#b4edcb'; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
    ctx.fillRect(drag.p.x, drag.p.y, drag.current.x - drag.p.x, drag.current.y - drag.p.y);
    ctx.strokeRect(drag.p.x, drag.p.y, drag.current.x - drag.p.x, drag.current.y - drag.p.y); ctx.setLineDash([]);
  }
  if (selected.size) {
    const b = bounds(selection()), top = screen({ x: b.minX, y: b.maxY }); ctx.strokeStyle = '#b4edcb88'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]); ctx.strokeRect(top.x - 4, top.y - 4, (b.maxX - b.minX) * scale + 8, (b.maxY - b.minY) * scale + 8); ctx.setLineDash([]);
    $('position').textContent = `X ${b.minX.toFixed(2)} · Y ${b.minY.toFixed(2)} mm`;
  } else $('position').textContent = 'No selection';
  studio?.paint(screen);
  if(virtualHead){
   const [x,y]=virtualHead.position,q=screen({x,y})
   ctx.save();ctx.strokeStyle=virtualHead.power>0?'#ffc069':'#76dcff'
   ctx.lineWidth=2;ctx.beginPath();ctx.arc(q.x,q.y,7,0,Math.PI*2)
   ctx.moveTo(q.x-12,q.y);ctx.lineTo(q.x+12,q.y);ctx.moveTo(q.x,q.y-12);ctx.lineTo(q.x,q.y+12);ctx.stroke()
   ctx.restore()
  }
}
function refresh() {

  raster?.refresh();
  posts?.refresh(imported, fileBusy||labActive);
  materialTests?.refresh();
  nesting?.refresh();
  for(const id of ['openTransformDialog','openArrangeDialog','openStockDialog','openOperationDialog'])$(id).disabled=!imported||fileBusy||labActive;
  $('openRecoveryDialog').disabled=fileBusy||labActive;
  $('openPresetsDialog').disabled=fileBusy||labActive;
  selected = new Set([...selected].filter(i => layout.groups[i] && editable(layout.groups[i])));
  refreshLayers();studio?.status();
  materialLibrary?.refresh();
  for(const key of ['width','height','x','y'])$(`stock${key[0].toUpperCase()+key.slice(1)}`).value=layout.stock[key];$('stockEnabled').checked=layout.stock.enabled;
  for(const id of ['stockWidth','stockHeight','stockX','stockY','stockEnabled','applyStock'])$(id).disabled=!imported||fileBusy||labActive;
  $('placementMode').value=layout.placement.mode;$('placementAnchor').value=layout.placement.anchor;$('headX').value=layout.placement.x;$('headY').value=layout.placement.y;
  for(const id of ['placementMode','placementAnchor','headX','headY','applyPlacement'])$(id).disabled=!imported||fileBusy||labActive;
  $('objects').replaceChildren(...layout.groups.map((g, i) => { const o = document.createElement('option'); o.value = i; o.disabled = !editable(g); o.selected = selected.has(i); o.textContent = `${i + 1}. ${g.name} · ${g.items.length} outlines · ${layer(g).name}${g.construction?' · construction':''}${layer(g).locked||g.locked?' · locked':''}${!layer(g).visible||g.hidden?' · hidden':''}${outsideBed(bounds([g]), bed) ? ' · outside bed' : ''}`; return o; }));
  const b = bounds(selection()), all = bounds(layout.groups), has = selected.size > 0;
  $('posX').value = has ? Number(b.minX.toFixed(5)) : ''; $('posY').value = has ? Number(b.minY.toFixed(5)) : '';
  $('sizeW').value=has?Number((b.maxX-b.minX).toFixed(5)):'';$('sizeH').value=has?Number((b.maxY-b.minY).toFixed(5)):'';
  $('dimensions').textContent = has ? `Selection ${(b.maxX - b.minX).toFixed(2)} × ${(b.maxY - b.minY).toFixed(2)} mm` : 'Select outlines to place them.';
  $('machinePens').disabled=$('openMiyachi').disabled=!imported||fileBusy||labActive;
  if($('importLightBurn'))$('importLightBurn').disabled=fileBusy||labActive;
  for (const id of ['openDat','newStudy', 'importDxf', 'importSvg', 'appendArtwork', 'openStudy', 'refreshRecovery']) $(id).disabled = (fileBusy || labActive);
  $('copyParts').disabled=!imported||fileBusy||labActive||!has;
  $('pasteParts').disabled=fileBusy||labActive;
  for (const id of ['saveStudy', 'objects', 'selectAll', 'moveLayout', 'margin', 'addLayer', 'buildPreview']) $(id).disabled = !imported || (fileBusy || labActive);
  $('saveStudy').disabled ||= !layout.groups.length&&!dirty&&!doc.paths.length;
  for (const id of ['applyPosition', 'posX', 'posY', 'ungroup', 'toCorner', 'centerBed', 'clearSelection', 'duplicate', 'deleteParts', 'rotateLeft', 'rotateRight', 'rotateCustom', 'rotationDegrees', 'assignLayer', 'assignParts', 'arrangeSelected', 'packingGap', 'packingRotation', 'sizeW', 'sizeH', 'aspectLock', 'applySize', 'mirrorX', 'mirrorY', 'alignMode', 'alignParts', 'arrayColumns', 'arrayRows', 'arrayGap', 'arrayParts', 'repairTolerance', 'repairGaps', 'clearRepair']) $(id).disabled = !imported || (fileBusy || labActive) || !has;
  $('recoverStudy').disabled=(fileBusy || labActive)||!$('recoveryList').value;
  $('renamePart').disabled = $('partName').disabled = !imported || (fileBusy || labActive) || selected.size !== 1;
  $('partName').value = selected.size === 1 ? selection()[0].name : '';
  $('group').disabled = !imported || (fileBusy || labActive) || selected.size < 2;
  $('undo').disabled = (fileBusy || labActive) || !undo.length; $('redo').disabled = (fileBusy || labActive) || !redo.length;
  if (imported) {
    const outside = layout.groups.filter(g => outsideBed(bounds([g]), bed)).length;
    $('artworkStatus').textContent = `${layout.groups.reduce((n,g)=>n+g.items.length,0)} outlines · ${layout.groups.length} groups · layout ${(layout.groups.length ? all.maxX - all.minX : 0).toFixed(2)} × ${(layout.groups.length ? all.maxY - all.minY : 0).toFixed(2)} mm. ${outside ? `${outside} group${outside === 1 ? '' : 's'} outside the study bed. ` : 'All artwork bounds inside study bed. '}${layout.layers.filter(l=>!l.visible&&l.include).length} hidden layer(s) included in preview. Source display curves ≤0.01 mm tolerance before scaling; build Preview to inspect contours, repairs and compensated paths. ${doc.warnings.join(' ')}`;
  } else $('artworkStatus').textContent = 'Import SVG or DXF artwork to start a study.';
  tree?.(layout,selected);
  draw();
}
async function fileAction(action,payload) {
  if (fileBusy || labActive) return; fileBusy = true; $('artworkError').textContent = ''; refresh();
  try {
    studio?.cancel();
    const previous=snapshot(copy(layout));
    const result = await window.laserTool.study(action, ['generate-tests','lightburn','handoff-open'].includes(action)?payload:action==='paste'&&payload?{...layout,pasteMode:true}:['save','append','import','import-svg','paste','place-import'].includes(action) ? layout : action==='recover'?$('recoveryList').value:undefined);
    if (!result) return;
    example=action==="example";
    const added=Number.isInteger(result.addedFrom);
    if (action !== 'save') {
      doc=result.doc;layout=result.layout;
      if(action==='paste'&&payload?.pointer){
        const groups=layout.groups.slice(result.addedFrom||0),b=bounds(groups)
        translate(groups,payload.pointer.x-b.minX,payload.pointer.y-b.minY)
        layout=validateProject(layout,doc)
      }
      selected=editableSelection();activeLayerId=result.addedLayerId||layout.layers[0].id;
      lab?.invalidate();clearDiagnosticFocus(); preview.invalidate();
      if(added&&(imported||action==='paste')){undo.push(imported?previous:{...copy(layout),groups:[]});if(undo.length>50)undo.shift();selected=new Set(layout.groups.flatMap((g,i)=>i>=result.addedFrom&&editable(g)?[i]:[]));}
      else undo=[];
      redo=[];imported=true;
    }
    baseline = action === 'save' || !result.dirty ? stateKey() : null;
    if(result.name)name=result.name;setDirty(action === 'save' ? false : result.dirty);
    if (action !== 'save') {
      $('placementStatus').textContent = action==='paste'&&payload?'Pasted artwork at the requested position.':action==='paste'?'Pasted artwork is selected and offset from the copied position. Size, spacing and layer settings are preserved.':action==='new'?'Empty study. Draw on the canvas or import SVG or DXF artwork.':added?'Added artwork is selected at the stock corner. Move or resize it as needed; existing artwork and settings are preserved.':action==='import'||action==='import-svg'||action==='append'?'Artwork translated together to the stock corner at original size. DXF intent is cut; SVG intent is fill. Set speed/power, and size logos with linked width/height.':'Saved arrangement restored.';
      if(action==='example')$('placementStatus').textContent='Editable example · Import replaces the square. Add artwork keeps it.';
      if(result.notice)$('placementStatus').textContent=result.notice;
      fitAll();
    }
    return true;
  } catch (error) { showError(error); }
  finally { fileBusy = false; refresh(); }
}
const layerTable=installLayers(()=>layout,edit);
installRelief((slices,config)=>{
 if(!imported||fileBusy||labActive)throw Error('Open an editable study first.')
 if(config.coupon&&layout.repeat?.count>1)throw Error('Set program runs to one before adding measured relief layers.')
 if(layout.layers.length+slices.length>64)throw Error('Too many layers. Reduce the slice count.')
 edit(()=>{
  selected=new Set()
  for(const {level,items} of slices){
   const layer=newLayer('Relief '+level+' / '+config.levels+(config.coupon?' · '+config.coupon.slice(0,55):''),layout.layers.length)
   layer.operation.kind='score';layer.operation.speed=config.feed;layer.operation.power=config.power
   layer.include=false
   layout.layers.push(layer)
   selected.add(layout.groups.length)
   layout.groups.push({id:freshId(),name:layer.name,layerId:layer.id,dx:0,dy:0,repairTolerance:0,items})
  }
 })
 if($('artworkError').textContent)throw Error($('artworkError').textContent)
 activeLayerId=layout.layers.at(-1).id
 refresh();fitAll()
 $('placementStatus').textContent='Relief layers added at XY 0,0. Output is off. Position all selected slices together, then assign settings in Layers & repeats.'
});
raster=installRaster(()=>reviewedProfile,{current:()=>layout,edit,fit:fitAll,ready:()=>imported&&!labActive&&!fileBusy})
installLightBurn(fileAction,bed)
installVariants(()=>layout,edit,()=>imported&&!labActive&&!fileBusy)
let usbMachine=false
window.addEventListener('usb-artwork',event=>{
 const d=event.detail
 if(layout.image?.enabled){d.error='Mixed jobs are GRBL file only. Turn off image output for vector-only USB.';return}
 if(!usbMachine){d.error='Select the GRBL post processor before reviewing a route.';return}
 if(!imported||fileBusy||labActive){d.error='Open a study and finish any active operation first.';return}
 if(d.mode==='dry'){
  d.layout=structuredClone(layout)
 }else{
  d.paths=selection().filter(g=>!g.construction&&editable(g)).flatMap(g=>paths(g).map(({path,points})=>({points,closed:path.closed})))
 }
})
posts=installPosts(()=>layout,p=>{
  reviewedProfile=p;
  bedCamera?.clear()
  usbMachine=p.kind==='grbl'
  Object.assign(bed,p.field);
  if(example&&!dirty&&!undo.length&&!redo.length){
    layout.stock.width=bed.width;
    layout.stock.height=Math.min(400,bed.height);
    baseline=stateKey();
  }
  document.querySelector('.canvas-label').textContent='FIELD '+bed.width+' × '+bed.height+' mm';
  lab?.invalidate();preview.invalidate();fit();refresh();
});
$('openDat').onclick=()=>fileAction('open-dat');
installMiyachi(()=>layout,()=>activeLayerId,draft=>edit(()=>{
  layout.miyachi=draft.miyachi;
  layout.layers.forEach((l,i)=>{
    const edited=draft.layers[i];
    l.miyachi=edited.miyachi;
    if(['fill','fill-line'].includes(l.operation.kind))
      for(const field of ['interval','scanAngle','order'])l.operation[field]=edited.operation[field];
  });
}),()=>posts.planned());
$('importSvg').onclick=()=>fileAction('import-svg');
$('newStudy').onclick=()=>fileAction('new');
$('appendArtwork').onclick=()=>fileAction('append');
async function copyParts(){
  if(!imported||fileBusy||labActive||drag||!selected.size)return;
  fileBusy=true;$('artworkError').textContent='';refresh();
  try{const result=await window.laserTool.study('copy',{layout,selected:[...selected]});$('placementStatus').textContent=`Copied ${result.count} part${result.count===1?'':'s'}. Paste here or in another study.`;return true;}
  catch(error){showError(error);}finally{fileBusy=false;refresh();}
}
$('copyParts').onclick=copyParts;$('pasteParts').onclick=()=>fileAction('paste');
window.addEventListener('tools-closed',()=>refresh());
function editingText(){const el=document.activeElement;return el?.matches('input,textarea')||el?.isContentEditable;}
// Native Edit-menu commands also dispatch these events. Leave text fields alone.
document.addEventListener('copy',event=>{if(editingText()||document.querySelector('.tool-dialog[open]'))return;event.preventDefault();copyParts();});
document.addEventListener('paste',event=>{if(editingText()||document.querySelector('.tool-dialog[open]'))return;event.preventDefault();if(!drag)fileAction('paste');});
document.addEventListener('keydown',event=>{
  if(editingText()||document.querySelector('.tool-dialog[open]')||event.altKey||!(event.metaKey||event.ctrlKey)||event.shiftKey)return;
  const key=event.key.toLowerCase();if(!['c','v'].includes(key))return;
  event.preventDefault();if(drag)return;key==='c'?copyParts():fileAction('paste');
});
$('importDxf').onclick = () => fileAction('import'); $('openStudy').onclick = () => fileAction('open'); $('saveStudy').onclick = () => fileAction('save');
$('objects').onchange = () => { selected = new Set([...$('objects').selectedOptions].map(o => Number(o.value))); refresh(); };
$('clearSelection').onclick = () => { selected.clear(); refresh(); };
$('selectAll').onclick = () => { selected = editableSelection(); refresh(); };
$('applyPosition').onclick = () => {
  const x = Number($('posX').value), y = Number($('posY').value);
  if (!$('posX').value || !$('posY').value || !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e6 || Math.abs(y) > 1e6) return showError('Enter finite X/Y coordinates within ±1,000,000 mm.');
  const b = bounds(selection()); edit(() => translate(selection(), x - b.minX, y - b.minY));
};
function placeOnBed(mode, all = false) {
  if (!imported || fileBusy || labActive) return;
  const groups = all ? layout.groups : selection();
  try {
    if (all && groups.some(g => !editable(g))) throw new Error('Show and unlock all layers before moving the whole layout.');
    if ($('margin').value === '') throw new Error('Enter a bed margin in millimetres.');
    const move = placement(bounds(groups), bed, mode, Number($('margin').value));
    edit(() => { translate(groups, move.dx, move.dy); if (all) selected = editableSelection(); });
    if ($('artworkError').textContent) return;
    $('placementStatus').textContent = `${all ? 'Whole layout' : 'Selection'} ${mode === 'center' ? 'centered on bed' : 'moved to bed corner with margin'}. Scale and spacing preserved.${move.fits ? '' : ' Too large for the bed and margin; arrange smaller selections separately.'}`;
    fitAll();
  } catch (error) { showError(error); }
}
$('toCorner').onclick = () => placeOnBed('corner'); $('centerBed').onclick = () => placeOnBed('center'); $('moveLayout').onclick = () => placeOnBed('corner', true);
$('group').onclick = () => edit(() => {
  if (new Set(selection().map(g=>g.layerId)).size !== 1) throw new Error('Assign parts to the same layer before grouping.');
  if(new Set(selection().map(g=>!!g.construction)).size>1)throw Error('Group guides separately from output paths.');
  const first=selection()[0],repairTolerance=Math.max(...selection().map(g=>g.repairTolerance));
  const children=selection().map(g=>({name:g.name,count:g.items.length,shape:g.shape,children:g.children}))
  const items = selection().flatMap(g => g.items.map(item => ({ ...item, dx: item.dx + g.dx, dy: item.dy + g.dy })));
  layout.groups = layout.groups.filter((_, i) => !selected.has(i)); layout.groups.push({ id:freshId(), name:first.name, children, construction:first.construction, layerId:first.layerId, repairTolerance, items, dx: 0, dy: 0 }); selected = new Set([layout.groups.length - 1]);
});
$('ungroup').onclick = () => edit(() => {
  const groups = []; const next = new Set(); layout.groups.forEach((g, i) => { if (!selected.has(i)) groups.push(g); else if(g.children){
    let start=0
    for(const child of g.children){
      next.add(groups.length);groups.push({...g,id:freshId(),name:child.name,children:child.children,shape:child.shape,items:g.items.slice(start,start+child.count)});start+=child.count
    }
  }else for (const item of g.items) { next.add(groups.length); groups.push({ id:freshId(), construction:g.construction,name:`${g.name} outline`.slice(0,80), layerId:g.layerId, repairTolerance:g.repairTolerance, items: [{ ...item }], dx: g.dx, dy: g.dy }); } }); layout.groups = groups; selected = next;
});
function history(from, to) { if (fileBusy || labActive || !from.length) return; to.push(snapshot(copy(layout)));layout=from.pop();
 const state=remembered.get(layout);selected=state?.selected||editableSelection();activeLayerId=state?.activeLayerId||activeLayerId;commit(); }
$('undo').onclick = () => history(undo, redo); $('redo').onclick = () => history(redo, undo);
const point = event => { const r = canvas.getBoundingClientRect(); return { x: event.clientX - r.left, y: event.clientY - r.top }; };
function near(p, a, b) { const dx = b.x - a.x, dy = b.y - a.y, d = dx * dx + dy * dy; const t = d ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / d)) : 0; return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); }
canvas.onpointerdown = event => {
  if (fileBusy || labActive || event.button !== 0) return;
  canvas.focus({ preventScroll: true });
  const p = point(event), world = { x: (p.x - offset.x) / scale, y: (offset.y - p.y) / scale };
  {
    let hit=-1,nearest=6/scale;
    layout.groups.forEach((g, i) => { if (!editable(g)) return; for (const { points } of paths(g)) { for (let j = 1; j < points.length; j++) {const d=near(world,points[j-1],points[j]);if(d<=nearest){hit=i;nearest=d}} } });
    // Actual outlines take priority over empty space in a selection box.
    // A hit on an already selected outline preserves the multi-selection for dragging.
    const b = bounds(selection()), inside = selected.size && world.x >= b.minX && world.x <= b.maxX && world.y >= b.minY && world.y <= b.maxY;
    const additive = event.metaKey || event.ctrlKey || event.shiftKey;
    const priorSelection = new Set(selected);
    if (additive) { if (hit >= 0) selected.has(hit) ? selected.delete(hit) : selected.add(hit); }
    else if (hit >= 0) { if (!selected.has(hit)) selected = new Set([hit]); }
    else if (!inside) selected.clear();
    if (hit < 0 && (!inside || additive)) drag = { marquee: true, p, current: p, start: world, priorSelection, additive };
    else if (selected.size && !additive) drag = { p, original: snapshot(copy(layout)), selected: new Set(selected), changed: false };
    refresh();
  }
  if (drag) canvas.setPointerCapture(event.pointerId);
};
canvas.onpointermove = event => {
  if (!drag) return; const p = point(event), dx = p.x - drag.p.x, dy = p.y - drag.p.y;
  if (drag.marquee) { drag.current = p; }
  else if (drag.pan) { view = 'manual'; offset = { x: drag.offset.x + dx, y: drag.offset.y + dy }; }
  else {
    if (Math.hypot(dx, dy) < 2 && !drag.changed) return;
    if (Math.abs(dx / scale) > 1e6 || Math.abs(dy / scale) > 1e6 || [...drag.selected].some(i => Math.abs(drag.original.groups[i].dx + dx / scale) > 1e7 || Math.abs(drag.original.groups[i].dy - dy / scale) > 1e7)) return;
    drag.changed = true; for (const i of drag.selected) { layout.groups[i].dx = drag.original.groups[i].dx + dx / scale; layout.groups[i].dy = drag.original.groups[i].dy - dy / scale; }
  }
  draw();
};
function crossesBox(a,b,r){
 let lo=0,hi=1;
 for(const [key,min,max] of [['x',r.minX,r.maxX],['y',r.minY,r.maxY]]){
 const d=b[key]-a[key];
 if(!d){if(a[key]<min||a[key]>max)return false;continue}
 const u=(min-a[key])/d,v=(max-a[key])/d;
 lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v));
 }
 return lo<=hi;
}
function endDrag(cancel = false) {
  if (drag?.marquee) {
    selected = cancel || drag.additive ? new Set(drag.priorSelection) : new Set();
    if (!cancel && Math.hypot(drag.current.x - drag.p.x, drag.current.y - drag.p.y) >= 3) {
      const end = { x: (drag.current.x - offset.x) / scale, y: (offset.y - drag.current.y) / scale };
      const box = { minX: Math.min(drag.start.x, end.x), minY: Math.min(drag.start.y, end.y), maxX: Math.max(drag.start.x, end.x), maxY: Math.max(drag.start.y, end.y) };
      layout.groups.forEach((g, i) => { if (editable(g) && (end.x>=drag.start.x?contains(box, bounds([g])):paths(g).some(({points})=>points.some((p,j)=>j&&crossesBox(points[j-1],p,box))))) selected.add(i); });
    }
  }
  if (cancel && drag?.pan) { offset = drag.offset; view = drag.view; }
  if (drag?.changed) { if (cancel) layout = drag.original; else { undo.push(drag.original); if (undo.length > 50) undo.shift(); redo = []; lab?.invalidate(); clearDiagnosticFocus(); preview.invalidate(); setDirty(stateKey() !== baseline); } }
  drag = undefined; refresh();
}
canvas.onpointerup = () => endDrag(); canvas.onpointercancel = () => endDrag(true); canvas.onlostpointercapture = () => { if (drag) endDrag(true); };
function zoom(factor, p = { x: size().w / 2, y: size().h / 2 }) { if (drag) return; view = 'manual'; const next = Math.max(.000001, Math.min(100, scale * factor)), ratio = next / scale; offset = { x: p.x - (p.x - offset.x) * ratio, y: p.y - (p.y - offset.y) * ratio }; scale = next; draw(); }
canvas.addEventListener('wheel', event => { event.preventDefault(); zoom(event.deltaY < 0 ? 1.1 : 1 / 1.1, point(event)); }, { passive: false });
$('fitAll').onclick = fitAll; $('fit').onclick = fit; $('fitArtwork').onclick = fitArtwork; $('zoomIn').onclick = () => zoom(1.2); $('zoomOut').onclick = () => zoom(1 / 1.2);
canvas.addEventListener('keydown', event => {
  if (fileBusy || labActive) return;
  if (event.key === 'Escape') { event.preventDefault(); if (drag) endDrag(true); else { selected.clear(); refresh(); } return; }
  if (drag) return;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') { event.preventDefault(); selected = editableSelection(); refresh(); return; }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? history(redo, undo) : history(undo, redo); return; }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicate(); return; }
  if (['Delete','Backspace'].includes(event.key)) { event.preventDefault(); deleteParts(); return; }
  const vector = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,1], ArrowDown: [0,-1] }[event.key];
  if (vector && selected.size && !event.metaKey && !event.ctrlKey && !event.altKey) { event.preventDefault(); const step = event.shiftKey ? 10 : 1; edit(() => translate(selection(), vector[0] * step, vector[1] * step)); }
});

function option(value,text) { const o=document.createElement('option');o.value=value;o.textContent=text;return o; }
function refreshLayers() {
  if (!layout.layers.some(l=>l.id===activeLayerId)) activeLayerId=layout.layers[0].id;
  const active=layout.layers.find(l=>l.id===activeLayerId), destination=$('assignLayer').value;
  $('layerCount').textContent=String(layout.layers.length);
  $('layerList').replaceChildren(...layout.layers.map(l=>option(l.id,`${l.name} · ${layout.groups.filter(g=>g.layerId===l.id).length} parts${l.include?'':' · excluded'}${l.visible?'':' · hidden'}${l.locked?' · locked':''}`)));
  $('layerList').value=activeLayerId;
  layerTable(activeLayerId,!imported||fileBusy||labActive);
  $('assignLayer').replaceChildren(...layout.layers.map(l=>option(l.id,`${l.name}${l.locked?' · locked':''}`)));
  $('assignLayer').value=layout.layers.some(l=>l.id===destination)?destination:activeLayerId;
  $('layerName').value=active.name;$('layerColor').value=active.color;
  for(const key of ['visible','locked','include']) $(`layer${key[0].toUpperCase()+key.slice(1)}`).checked=active[key];
  if(!$('operationDialog').open){
    if(operationEditor)operationEditor.write(active.operation);
  }
  $('openOperationDialog').textContent='Edit '+active.name+'…'
  $('operationSummary').textContent=`${active.operation.kind==='unassigned'?'No operation assigned':active.operation.kind} · ${active.operation.speed??'—'} mm/min · ${active.operation.power??'—'}% · ${active.operation.passes} pass${active.operation.passes===1?'':'es'}${active.operation.airAssist?' · air on':''}`+cutSummary(active.operation);
  for(const id of ['layerList','layerName','layerColor','renameLayer','layerVisible','layerLocked','layerInclude','operationKind','operationSpeed','operationPower','operationPasses','operationKerf','operationKerfSide','operationReverseCut','operationFillRule','operationInterval','operationScanAngle','operationOverscan','operationAirAssist','operationOrder','operationOutlineSpeed','operationOutlinePower','operationOutlinePasses','kerfOffset','convertKerf','applyOperation','confirmOperation']) $(id).disabled=!imported||(fileBusy || labActive);
  $('removeLayer').disabled=!imported||(fileBusy || labActive)||layout.layers.length===1||layout.groups.some(g=>g.layerId===activeLayerId);
  $('layerUp').disabled=!imported||(fileBusy || labActive)||layout.layers[0].id===activeLayerId;
  $('layerDown').disabled=!imported||(fileBusy || labActive)||layout.layers.at(-1).id===activeLayerId;
}
const panelNames=['layers','preview','lab','machine'];
for(const name of panelNames){
  const button=$(`${name}Tab`);
  button.setAttribute('aria-controls',`${name}Panel`);
  button.tabIndex=name==='layers'?0:-1;
  button.onclick=()=>{for(const tab of panelNames){$(`${tab}Panel`).hidden=tab!==name;$(`${tab}Tab`).setAttribute('aria-selected',String(tab===name));$(`${tab}Tab`).tabIndex=tab===name?0:-1;}document.querySelector('aside').scrollTop=0;};
  button.onkeydown=event=>{
    const i=panelNames.indexOf(name),next=event.key==='ArrowRight'?(i+1)%panelNames.length:event.key==='ArrowLeft'?(i+panelNames.length-1)%panelNames.length:event.key==='Home'?0:event.key==='End'?panelNames.length-1:null;
    if(next===null)return;event.preventDefault();event.stopPropagation();const target=$(`${panelNames[next]}Tab`);target.click();target.focus();
  };
}
$('layerList').onchange=()=>{activeLayerId=$('layerList').value;refresh();};
$('addLayer').onclick=()=>edit(()=>{const l=newLayer(`Layer ${layout.layers.length+1}`,layout.layers.length);layout.layers.push(l);activeLayerId=l.id;});
$('removeLayer').onclick=()=>edit(()=>{if(layout.layers.length===1||layout.groups.some(g=>g.layerId===activeLayerId))throw new Error('Only empty layers can be removed.');layout.layers=layout.layers.filter(l=>l.id!==activeLayerId);});
function updateLayer(fn){edit(()=>fn(layout.layers.find(l=>l.id===activeLayerId)));}
$('renameLayer').onclick=()=>updateLayer(l=>{l.name=$('layerName').value;l.color=$('layerColor').value;});
for(const key of ['visible','locked','include']) $(`layer${key[0].toUpperCase()+key.slice(1)}`).onchange=e=>updateLayer(l=>{l[key]=e.target.checked;});
for(const [id,step] of [['layerUp',-1],['layerDown',1]]) $(id).onclick=()=>edit(()=>{const i=layout.layers.findIndex(l=>l.id===activeLayerId),j=i+step;if(j>=0&&j<layout.layers.length)[layout.layers[i],layout.layers[j]]=[layout.layers[j],layout.layers[i]];});
$('assignParts').onclick=()=>edit(()=>{const target=layout.layers.find(l=>l.id===$('assignLayer').value);if(target.locked)throw new Error('Unlock the destination layer first.');for(const g of selection())g.layerId=target.id;activeLayerId=target.id;});
$('renamePart').onclick=()=>edit(()=>{if(selected.size===1)selection()[0].name=$('partName').value;});
function duplicate(){edit(()=>{const groups=selection().map(g=>({...copy(g),id:freshId(),name:`${g.name} copy`.slice(0,80),dx:g.dx+10,dy:g.dy+10}));selected=new Set(groups.map((_,i)=>layout.groups.length+i));layout.groups.push(...groups);});}
function deleteParts(){edit(()=>{layout.groups=layout.groups.filter((_,i)=>!selected.has(i));selected.clear();});}
function rotate(degrees){if(!selected.size)return;const b=bounds(selection());edit(()=>rotateGroups(selection(),degrees,{x:(b.minX+b.maxX)/2,y:(b.minY+b.maxY)/2}));}
$('arrangeSelected').onclick=()=>{
  edit(()=>{
    if($('margin').value===''||$('packingGap').value==='')throw new Error('Enter a bed margin and part gap.');
    const stock=layout.stock.enabled?layout.stock:{...bed,x:0,y:0};
    const arranged=arrangeOnBed(doc,selection(),stock,{margin:Number($('margin').value),gap:Number($('packingGap').value),allowRotation:$('packingRotation').checked,obstacles:layout.groups.filter((_,i)=>!selected.has(i)),padding:g=>layer(g).operation.kind==='cut'?Math.abs(layer(g).operation.kerf):0});
    translate(arranged,stock.x,stock.y);
    let next=0;layout.groups=layout.groups.map((g,i)=>selected.has(i)?arranged[next++]:g);
  });
  if(!$('artworkError').textContent){$('placementStatus').textContent='Selected parts arranged at original scale with rectangular clearance. Unselected parts stayed fixed and their rectangular envelopes were checked for overlap. Group holes with their outer part before arranging.';fit();}
};
$('applyStock').onclick=()=>edit(()=>{layout.stock={enabled:$('stockEnabled').checked,width:Number($('stockWidth').value),height:Number($('stockHeight').value),x:Number($('stockX').value),y:Number($('stockY').value)};});
function applyPlacement(){
 const x=$('headX').valueAsNumber,y=$('headY').valueAsNumber
 if(![x,y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e7)){
  refresh()
  $('previewSummary').textContent='Invalid head coordinates. Restored the last valid position.'
  return
 }
 edit(()=>{layout.placement={mode:$('placementMode').value,anchor:$('placementAnchor').value,x,y}})
}
for(const id of ['placementMode','placementAnchor','headX','headY']){
 const field=$(id)
 field.oninput=()=>{
  preview.invalidate();lab?.invalidate()
  posts?.refresh(imported,true)
  $('previewSummary').textContent='Placement changed. Finish editing, then rebuild Preview.'
 }
 field.onchange=applyPlacement
 field.onblur=()=>{
  const p=layout.placement
  if(field.value!==String(({placementMode:p.mode,placementAnchor:p.anchor,headX:p.x,headY:p.y})[id]))applyPlacement()
  else posts?.refresh(imported,fileBusy||labActive)
 }
}
$('applyPlacement').onclick=applyPlacement
$('repairGaps').onclick=()=>edit(()=>{if($('repairTolerance').value==='')throw new Error('Enter a gap tolerance.');const t=Number($('repairTolerance').value);for(const g of selection())g.repairTolerance=t;});
$('clearRepair').onclick=()=>edit(()=>{for(const g of selection())g.repairTolerance=0;});
function selectionCenter(){const b=bounds(selection());return {x:(b.minX+b.maxX)/2,y:(b.minY+b.maxY)/2};}
$('mirrorX').onclick=()=>edit(()=>scaleGroups(selection(),-1,1,selectionCenter()));
$('mirrorY').onclick=()=>edit(()=>scaleGroups(selection(),1,-1,selectionCenter()));
for(const [id,other] of [['sizeW','sizeH'],['sizeH','sizeW']])$(id).oninput=()=>{if($('aspectLock').checked&&selected.size){const b=bounds(selection()),w=b.maxX-b.minX,h=b.maxY-b.minY;if(!w||!h)return;$(other).value=Number((Number($(id).value)*(id==='sizeW'?h/w:w/h)).toFixed(5));}};
$('applySize').onclick=()=>edit(()=>{const b=bounds(selection()),w=Number($('sizeW').value),h=Number($('sizeH').value);const width=b.maxX-b.minX,height=b.maxY-b.minY;if(width&&w<=0||height&&h<=0)throw new Error('Enter positive dimensions.');scaleGroups(selection(),width?w/width:1,height?h/height:1,{x:b.minX,y:b.minY});});
$('alignParts').onclick=()=>edit(()=>{
 const groups=selection();if(groups.length<2)throw new Error('Select at least two parts to align.');const b=bounds(groups),mode=$('alignMode').value;
 if(mode.startsWith('distribute')){if(groups.length<3)throw new Error('Select at least three parts to distribute.');const x=mode==='distributeX',axis=x?'X':'Y',sorted=groups.map(g=>({g,b:bounds([g])})).sort((a,b)=>a.b['min'+axis]-b.b['min'+axis]);const total=sorted.reduce((s,e)=>s+e.b['max'+axis]-e.b['min'+axis],0),gap=(b['max'+axis]-b['min'+axis]-total)/(groups.length-1);if(gap<0)throw new Error('Selection is too narrow for non-overlapping distribution.');let cursor=b['min'+axis];for(const e of sorted){translate([e.g],x?cursor-e.b.minX:0,x?0:cursor-e.b.minY);cursor+=e.b['max'+axis]-e.b['min'+axis]+gap;}}
 else for(const g of groups){const c=bounds([g]);const dx={left:b.minX-c.minX,right:b.maxX-c.maxX,centerX:(b.minX+b.maxX-c.minX-c.maxX)/2}[mode]??0;const dy={bottom:b.minY-c.minY,top:b.maxY-c.maxY,centerY:(b.minY+b.maxY-c.minY-c.maxY)/2}[mode]??0;translate([g],dx,dy);}
});
$('arrayParts').onclick=()=>edit(()=>{const columns=Number($('arrayColumns').value),rows=Number($('arrayRows').value),gap=Number($('arrayGap').value);if(![columns,rows].every(n=>Number.isInteger(n)&&n>=1&&n<=100)||!Number.isFinite(gap)||gap<0||gap>10000)throw new Error('Use 1–100 rows/columns and a nonnegative gap.');const original=selection(),b=bounds(original);if(layout.groups.length+original.length*(columns*rows-1)>2000)throw new Error('Array exceeds 2,000 parts.');const next=new Set(selected);for(let row=0;row<rows;row++)for(let col=0;col<columns;col++){if(!row&&!col)continue;for(const g of original){next.add(layout.groups.length);layout.groups.push({...copy(g),id:freshId(),name:`${g.name} ${col+1},${row+1}`.slice(0,80),dx:g.dx+col*(b.maxX-b.minX+gap),dy:g.dy+row*(b.maxY-b.minY+gap)});}}selected=next;});
$('duplicate').onclick=duplicate;$('deleteParts').onclick=deleteParts;
$('rotateLeft').onclick=()=>rotate(90);$('rotateRight').onclick=()=>rotate(-90);
$('rotateCustom').onclick=()=>{$('rotationDegrees').value===''?showError('Enter a rotation in degrees.'):rotate(Number($('rotationDegrees').value));};


async function saveRecovery(){
 if(!dirty||!imported)return;if(fileBusy){recoveryTimer=setTimeout(saveRecovery,600);return;}
 const savingKey=stateKey();try{const saved=await window.laserTool.study('autosave',{layout,name});if(saved&&dirty&&stateKey()===savingKey)$('recoveryStatus').textContent=`Recovery saved ${new Date(saved.savedAt).toLocaleTimeString()}`;}
 catch(e){$('recoveryStatus').textContent='Recovery pending: '+e.message;recoveryTimer=setTimeout(saveRecovery,1500);}
}
async function refreshRecovery(){try{const records=await window.laserTool.study('recoveries');$('recoveryList').replaceChildren(option('','Choose recovery…'),...records.map(r=>{const o=option(r.id,`${r.name} · ${r.updatedAt?r.updatedAt.slice(0,16):'unreadable'}`);o.disabled=!r.valid;return o;}));if(records.length)$('recoveryStatus').textContent=`${records.length} recovery snapshot(s) available.`;refresh();}catch(e){$('recoveryStatus').textContent=e.message;}}
$('refreshRecovery').onclick=refreshRecovery;$('recoveryList').onchange=refresh;$('recoverStudy').onclick=()=>fileAction('recover');
operationEditor=installOperationEditor({
 tabPreview:operation=>{
  const draft=copy(layout)
  delete draft.image;delete draft.repeat
  for(const l of draft.layers){
   l.include=l.id===activeLayerId
   if(l.include){delete l.repeat;l.operation={...operation,passes:1}}
  }
  return window.laserTool.study('preview',draft)
 },
 getLayer:()=>layout.layers.find(l=>l.id===activeLayerId)||layout.layers[0],
 apply:operation=>{if(!imported||fileBusy||labActive)return false;updateLayer(l=>{l.operation=operation;});return !$('artworkError').textContent;},
 onError:showError,
});
fileBusy=true;
materialLibrary=installMaterialLibrary({editor:operationEditor,getLayer:()=>layout.layers.find(l=>l.id===activeLayerId)||layout.layers[0],canEdit:()=>imported&&!fileBusy&&!labActive,canManage:()=>!fileBusy&&!labActive});
materialLibrary.ready.then(refreshRecovery).finally(()=>{
  fileBusy=false;
  fileAction('example');
});
materialTests=installMaterialTests({bed,canEdit:()=>!fileBusy&&!labActive,getLayout:()=>layout,getGeometry:g=>paths(g).map(p=>p.points),create:spec=>fileAction('generate-tests',spec),edit:fn=>{edit(fn);return !$('artworkError').textContent;},offerPreset:recipe=>materialLibrary.offer(recipe),selectSample:id=>{const g=layout.groups.find(g=>g.id===id);if(g)navigateDiagnostic({message:g.name,target:{groupId:g.id,layerId:g.layerId}},[0,0],'artwork');}});
lab=installLab(value=>{labActive=value;refresh();});

new ResizeObserver(() => { if (drag) endDrag(true); if (view === 'artwork') fitArtwork(); else if (view === 'all') fitAll(); else if (view === 'bed') fit(); else draw(); }).observe(canvas.parentElement);
installStockEditor(()=>layout.stock,stock=>{edit(()=>{layout.stock=stock;});return !$('artworkError').textContent;},bed);
nesting=installNesting({
  available:()=>imported&&!fileBusy&&!labActive&&selected.size>0,
  snapshot:()=>({doc,groups:selection(),obstacles:layout.groups.filter((_,i)=>!selected.has(i)),layers:layout.layers,stock:layout.stock.enabled?layout.stock:{...bed,x:0,y:0},key:stateKey()}),
  setBusy:value=>{fileBusy=value;if(value)$('artworkError').textContent='';refresh();},
  apply:(groups,key)=>{if(stateKey()!==key){showError(new Error('The study changed during the search. Nothing moved.'));return false;}edit(()=>{let next=0;layout.groups=layout.groups.map((g,i)=>selected.has(i)?groups[next++]:g);});return !$('artworkError').textContent;},
  onError:showError,
  onSuccess:message=>{$('placementStatus').textContent=message;fitAll();},
});
const drawingAPI={canvas,ctx,draw,refresh,edit,selection,paths,bounds,bed,zoom,point,editable,
 layout:()=>layout,active:()=>layout.layers.find(l=>l.id===activeLayerId),
 select:groups=>{selected=new Set(groups.map(g=>layout.groups.indexOf(g)).filter(i=>i>=0))},
 blocked:()=>!imported||fileBusy||labActive||!!drag,
 camera:()=>({offset,scale}),pan:p=>{view='manual';offset=p;draw()},
 fitBounds:b=>{view='manual';fitBounds(b)},
 placeImport:()=>fileAction('place-import'),
 paste:where=>fileAction('paste',where),
 pristine:()=>example&&!dirty&&layout.groups.length===1,
 cut:async()=>{if(await copyParts())deleteParts()},
 exportSVG:async()=>{try{const file=await window.laserTool.study('export-artwork',layout);if(file)$('placementStatus').textContent='Exported '+file}catch(e){showError(e)}}
};
studio=drawing(drawingAPI);
const registerButton=document.createElement('button')
registerButton.id='registerSelection';registerButton.hidden=true
document.body.append(registerButton)
const openRegistration=installRegistration({
 context(){
  const groups=selection()
  if(!imported||fileBusy||labActive||!$('usbStop').disabled)throw Error('Finish the current task and disconnect USB before alignment.')
  if(!groups.length||!groups.every(editable))throw Error('Select unlocked artwork to register.')
  const lines=groups.flatMap(g=>paths(g).map(({points,path})=>path.closed?[...points,points[0]]:points))
  return {lines,groups,layout,doc,bounds:bounds(groups),...bed,...bedCamera.snapshot(),machine:$('machineChoice').value,relative:layout.placement.mode!=='bed'}
 },
 apply(s,t){
  const current=selection()
  if(s.layout!==layout||s.doc!==doc||s.photo!==bedCamera.snapshot().photo||s.machine!==$('machineChoice').value||
    s.width!==bed.width||s.height!==bed.height||!imported||fileBusy||labActive||!$('usbStop').disabled||
    current.length!==s.groups.length||current.some((g,i)=>g!==s.groups[i]||!editable(g)))throw Error('Setup changed. Reopen registration.')
  edit(()=>{
   rotateGroups(current,t.degrees,{x:0,y:0})
   translate(current,t.dx,t.dy)
   if(outsideBed(bounds(current),bed))throw Error('Registration exceeds bed bounds.')
   layout.placement.mode='bed'
  })
  if($('artworkError').textContent)throw Error($('artworkError').textContent)
  fit()
 }
})
registerButton.onclick=()=>{try{openRegistration()}catch(e){showError(e);$('placementStatus').textContent=e.message}}
installHandoff(()=>{
 if(fileBusy||labActive||drag||studio?.busy()||!$('usbStop').disabled)throw Error('Finish editing and disconnect USB first.')
 return {layout,name,profile:reviewedProfile,imported}
},data=>fileAction('handoff-open',data))
tree=workshop({...drawingAPI,choose(i,additive){
  if(!editable(layout.groups[i])||drawingAPI.blocked())return;
  if(!additive)selected.clear();
  if(selected.has(i))selected.delete(i);else selected.add(i);
  activeLayerId=layout.groups[i].layerId;
  refresh();
  document.querySelector('[data-entity="'+i+'"]')?.focus({preventScroll:true});
}});
bedCamera=installBedCamera({fit,draw,canvas,ready:()=>usbMachine&&bed.width===400&&bed.height===415&&imported&&!fileBusy&&!labActive,
 absolute:()=>layout.placement.mode==='bed',
 setAbsolute:()=>edit(()=>{layout.placement.mode='bed'}),
 place(event){
  const groups=selection()
  if(!groups.length||!groups.every(editable))throw Error('Select unlocked artwork first.')
  const p=point(event),c=selectionCenter(),b=bounds(groups)
  const dx=(p.x-offset.x)/scale-c.x,dy=(offset.y-p.y)/scale-c.y
  if(b.minX+dx<0||b.minY+dy<0||b.maxX+dx>bed.width||b.maxY+dy>bed.height)throw Error('Choose a position inside the bed.')
  edit(()=>translate(groups,dx,dy))
 }})
installMCP(()=>{
 if(!imported||!reviewedProfile||fileBusy||labActive||drag||!$('usbStop').disabled||document.querySelector('dialog[open]'))
  throw Error('Finish the current task, close dialogs and disconnect USB first.')
 return {doc,layout,profile:reviewedProfile}
},(next,action,args)=>{
 if(studio?.busy()||document.activeElement?.matches('input,textarea,select,[contenteditable=true]'))
  throw Error('Finish editing on the canvas first.')
 edit(()=>{
  layout=next.layout
  if(action==='add_layer')activeLayerId=next.ids[0]
  else if(args.layer)activeLayerId=args.layer
  selected=new Set(layout.groups.flatMap((g,i)=>next.ids.includes(g.id)?[i]:[]))
 })
 if($('artworkError').textContent)throw Error($('artworkError').textContent)
 if(next.ids.length&&action!=='add_layer')fitAll()
 $('placementStatus').textContent='MCP · '+action+' · Undo available'
})
refresh(); fit();
})();

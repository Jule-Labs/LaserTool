import { cutSummary } from './kerf.mjs';
import { freshId } from './project.mjs';
import { validateMaterialLibrary, materialLabel } from './materials.mjs';
const summary=o=>`${o.kind} · ${o.speed??'—'} mm/min · ${o.power??'—'}% · ${o.passes} pass${o.passes===1?'':'es'}`+cutSummary(o);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function installMaterialLibrary({editor,getLayer,canEdit,canManage}){
 const $=id=>document.getElementById(id),dialog=$('presetsDialog'),operationDialog=$('operationDialog');
 let suppliedTestDate=null;
 let library={version:1,materials:[]},loaded=false,busy=false,source=null,selectedMaterial='',selectedOperation='',loadError='';
 const option=(value,label)=>{const o=document.createElement('option');o.value=value;o.textContent=label;return o;};
 const material=()=>library.materials.find(m=>m.id===$('materialList').value);
 const preset=()=>material()?.operations.find(p=>p.id===$('presetList').value);
 const pickers=[];
 function picker(id,parent){
  const box=document.createElement('div');box.className='material-picker';box.id=id;
  const a=document.createElement('label');a.textContent='Material';const mat=document.createElement('select');mat.id=id+'Material';a.append(mat);
  const b=document.createElement('label');b.textContent='Operation preset';const op=document.createElement('select');op.id=id+'Operation';b.append(op);box.append(a,b);parent.prepend(box);
  const p={mat,op,inside:id==='operationPreset'};pickers.push(p);
  mat.onchange=()=>{selectedMaterial=mat.value;selectedOperation='';renderPickers();updateDraftStatus();};
  op.onchange=()=>{selectedMaterial=mat.value;selectedOperation=op.value;const m=library.materials.find(m=>m.id===selectedMaterial),r=m?.operations.find(r=>r.id===selectedOperation);if(r)loadRecipe(m,r);};
 }
 picker('layerPreset',$('operationSummary').parentElement);
 // Move the sidebar picker next to its operation summary, keeping layer controls first.
 $('operationSummary').before($('layerPreset'));
 picker('operationPreset',operationDialog);
 operationDialog.querySelector('.dialog-heading').after($('operationPreset'));
 const status=document.createElement('p');status.id='operationPresetState';status.className='muted';$('operationPreset').after(status);
 const manage=document.createElement('button');manage.id='manageOperationPresets';manage.textContent='Save / manage presets…';manage.onclick=()=>{$('openPresetsDialog').click();};
 operationDialog.querySelector('.dialog-actions').prepend(manage);
 function renderPickers(){for(const p of pickers){p.mat.replaceChildren(option('','Choose material…'),...library.materials.map(m=>option(m.id,materialLabel(m))));p.mat.value=selectedMaterial;const m=library.materials.find(m=>m.id===selectedMaterial);p.op.replaceChildren(option('','Custom settings'),...(m?.operations||[]).map(o=>option(o.id,o.name)));p.op.value=selectedOperation;if(!p.inside){const recipe=m?.operations.find(o=>o.id===selectedOperation);if(!recipe||!equal(recipe.operation,getLayer().operation))p.op.value='';}}refresh();updateDraftStatus();}
 function updateDraftStatus(){
  const m=library.materials.find(m=>m.id===selectedMaterial),p=m?.operations.find(o=>o.id===selectedOperation);
  if(!p){status.textContent='Custom settings. Save a recipe to reuse them for this material.';return;}
  try{status.textContent=(equal(editor.read(),p.operation)?'Preset: ':'Modified from ')+p.name+'. Apply or OK copies these settings to the layer.';}catch{status.textContent='Modified from '+p.name+'. Correct the fields before applying.';}
 }
 operationDialog.addEventListener('input',updateDraftStatus);operationDialog.addEventListener('change',updateDraftStatus);
 operationDialog.addEventListener('click',e=>{if(['applyOperation','convertKerf'].includes(e.target.id))updateDraftStatus();});
 function loadRecipe(m,p){
  dialog.close();
  if(!operationDialog.open)$('openOperationDialog').click();
  selectedMaterial=m.id;selectedOperation=p.id;
  editor.write(structuredClone(p.operation));$('artworkError').textContent='';renderPickers();updateDraftStatus();
 }
 function renderOperations(operationId=''){
  const m=material();$('presetList').replaceChildren(option('','Choose saved operation…'),...(m?.operations||[]).map(p=>option(p.id,p.name)));$('presetList').value=operationId;
  const p=preset();$('presetName').value=p?.name||'';$('presetNotes').value=p?.notes||'';$('presetTested').checked=!!(p?.tested&&source&&equal(p.operation,source));
  $('savedPresetSummary').textContent=p?`${summary(p.operation)}${p.tested?' · tested '+p.testedOn:''}`:'Choose a recipe to load, or save the settings shown below as a new recipe.';refresh();
 }
 function render(materialId=$('materialList').value,operationId=$('presetList').value){
  $('materialList').replaceChildren(option('','New material…'),...library.materials.map(m=>option(m.id,materialLabel(m))));$('materialList').value=materialId;
  const m=material();$('presetMaterial').value=m?.name||'';$('presetThickness').value=m?.thickness??'';$('presetMeasuredThickness').value=m?.measuredThickness??'';
  renderOperations(operationId);renderPickers();
 }
 function refresh(){
  const enabled=loaded&&!busy&&canManage(),m=material(),p=preset();
  for(const el of dialog.querySelectorAll('input,select,textarea,button'))if(!el.hasAttribute('data-close-dialog'))el.disabled=!enabled;
  $('savePreset').disabled=!enabled||!m||!source;$('updatePreset').disabled=!enabled||!p||!source;
  $('applyPreset').disabled=!enabled||!p||!canEdit();$('deletePreset').disabled=!enabled||!p;$('deleteMaterial').disabled=!enabled||!m||m.operations.length>0;
  manage.disabled=!enabled||!canEdit();for(const p of pickers){p.mat.disabled=!enabled||!canEdit();p.op.disabled=!enabled||!canEdit()||!p.mat.value;}
 }
 async function action(action,value,after){
  if(busy||!loaded||!canManage())return;busy=true;$('materialError').textContent='';refresh();
  try{library=validateMaterialLibrary(await window.laserTool.study('material-edit',{action,value}));after?.();$('materialStatus').textContent='Saved locally. Existing layers and studies are unchanged.';}
  catch(e){$('materialError').textContent=e.message;}
  finally{busy=false;refresh();}
 }
 $('materialList').onchange=()=>render($('materialList').value,'');$('presetList').onchange=()=>renderOperations($('presetList').value);
 $('newMaterial').onclick=()=>{render('','');$('presetMaterial').focus();};
 $('saveMaterial').onclick=()=>{const id=material()?.id||freshId(),draft={name:$('presetName').value,notes:$('presetNotes').value,tested:$('presetTested').checked};action('save-material',{id,name:$('presetMaterial').value,thickness:$('presetThickness').value===''?null:Number($('presetThickness').value),measuredThickness:$('presetMeasuredThickness').value===''?null:Number($('presetMeasuredThickness').value)},()=>{selectedMaterial=id;selectedOperation='';render(id,'');$('presetName').value=draft.name;$('presetNotes').value=draft.notes;$('presetTested').checked=draft.tested;});};
 $('deleteMaterial').onclick=()=>{const id=material()?.id;action('delete-material',{materialId:id},()=>{if(selectedMaterial===id){selectedMaterial='';selectedOperation='';}render('','');});};
 $('applyPreset').onclick=()=>{const m=material(),p=preset();if(m&&p)loadRecipe(m,p);};
 function saveOperation(replace){
  const m=material(),previous=preset();if(!m||!source||replace&&!previous)return;
  const tested=$('presetTested').checked,id=replace?previous.id:freshId();
  const testedOn=tested?(replace&&previous.tested&&equal(previous.operation,source)?previous.testedOn:suppliedTestDate||new Date().toLocaleDateString('en-CA')):null;
  action('save-operation',{materialId:m.id,preset:{id,name:$('presetName').value,machineId:'falcon2-40w-study',notes:$('presetNotes').value,tested,testedOn,operation:source}},()=>{selectedMaterial=m.id;selectedOperation=id;render(m.id,id);if(operationDialog.open)dialog.close();});
 }
 $('savePreset').onclick=()=>saveOperation(false);$('updatePreset').onclick=()=>saveOperation(true);
 $('deletePreset').onclick=()=>{const m=material(),p=preset();if(m&&p)action('delete-operation',{materialId:m.id,operationId:p.id},()=>{if(selectedOperation===p.id)selectedOperation='';render(m.id,'');});};
 window.addEventListener('tools-opening',event=>{
  if(event.detail==='presetsDialog'){
   suppliedTestDate=null;
   $('materialError').textContent=loadError;$('materialStatus').textContent='';source=null;
   try{if(canEdit())source=operationDialog.open?editor.read():structuredClone(getLayer().operation);}catch(e){$('materialError').textContent=e.message;}
   $('presetSource').textContent=source?`Settings to save from ${operationDialog.open?'this dialog':'layer '+getLayer().name}: ${summary(source)}`:'Open a study with valid operation settings to save a recipe.';
   render(selectedMaterial||library.materials[0]?.id||'',selectedOperation);
  }else if(event.detail==='operationDialog'){const p=library.materials.find(m=>m.id===selectedMaterial)?.operations.find(p=>p.id===selectedOperation);if(!p||!equal(p.operation,getLayer().operation))selectedOperation='';renderPickers();}
 });
 async function load(){try{library=validateMaterialLibrary(await window.laserTool.study('material-library'));loaded=true;render();}catch(e){loadError='Could not read the library: '+e.message;$('materialError').textContent=loadError;loaded=false;refresh();}}
 function offer(recipe){
  $('openPresetsDialog').click();source=structuredClone(recipe.operation);suppliedTestDate=recipe.testedOn;
  const m=library.materials.find(m=>m.name===recipe.material&&m.thickness===recipe.thickness&&m.measuredThickness===recipe.measuredThickness);render(m?.id||'','');
  if(!m){$('presetMaterial').value=recipe.material;$('presetThickness').value=recipe.thickness??'';$('presetMeasuredThickness').value=recipe.measuredThickness??'';}
  $('presetName').value=recipe.name;$('presetNotes').value=recipe.notes;$('presetTested').checked=true;
  $('presetSource').textContent=`Recorded material observation (${recipe.testedOn}): ${summary(source)}. ${m?'Save as a new recipe.':'Save the material first, then name and save its recipe.'}`;
  refresh();
 }
 const ready=load();return {ready,offer,refresh:()=>{refresh();for(const p of pickers)if(!p.inside){const recipe=library.materials.find(m=>m.id===selectedMaterial)?.operations.find(o=>o.id===selectedOperation);p.op.value=recipe&&equal(recipe.operation,getLayer().operation)?selectedOperation:'';}}};
}

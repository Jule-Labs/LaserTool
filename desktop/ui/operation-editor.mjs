import { sideOf, sides, setCut, cutHint } from './kerf.mjs';
import { validateOperation } from './materials.mjs';
const fields=['kind','speed','power','passes','kerf','fillRule','interval','scanAngle','overscan','airAssist','order','outlineSpeed','outlinePower','outlinePasses'];
const strings=new Set(['kind','fillRule','order']),nullable=new Set(['speed','power','outlineSpeed','outlinePower']);
const field=key=>'operation'+key[0].toUpperCase()+key.slice(1);
export function installOperationEditor({getLayer,apply,onError}){
 const $=id=>document.getElementById(id),dialog=$('operationDialog'),body=dialog.querySelector('.operation-fields');
 const subtitle=document.createElement('p');subtitle.id='operationLayer';subtitle.className='muted';dialog.querySelector('.dialog-heading').after(subtitle);
 const cut=document.createElement('fieldset'),fill=document.createElement('fieldset'),outline=document.createElement('fieldset');
 function section(el,title,ids){const legend=document.createElement('legend');legend.textContent=title;el.append(legend);el.className='operation-section';const grid=document.createElement('div');grid.className='operation-fields';for(const id of ids)grid.append($(id).closest('label'));el.append(grid);body.after(el);}
 section(outline,'Outline stage',['operationOrder','operationOutlineSpeed','operationOutlinePower','operationOutlinePasses']);
 section(fill,'Fill settings',['operationFillRule','operationInterval','operationScanAngle','operationOverscan']);
 section(cut,'Cut compensation',['operationKerf','operationKerfSide','operationReverseCut']);cut.append($('convertKerf').closest('.compact-row'));
 const tabPanel=document.createElement('details');
 tabPanel.innerHTML=`<summary>Holding tabs</summary>
   <div class="operation-fields">
   <label>Tabs per outer loop<input type="number" id="tabCount" min="0" max="64" value="0"></label>
   <label>Gap length (mm)<input type="number" id="tabWidth" min=".05" max="50" step="any" value="1"></label></div>
   <p class="small-note">Zero disables tabs. Gaps follow the compensated beam path on every pass and run. Holes on this layer stay continuous. Check gold gaps in Preview. Gap length includes material lost to kerf.</p>`;
 cut.append(tabPanel);
 const count=$('tabCount'),gap=$('tabWidth');
 count.oninput=()=>{gap.disabled=count.valueAsNumber===0;};
 const side=$('operationKerfSide'),width=$('operationKerf'),travel=$('operationReverseCut');
 for(const [key,name] of Object.entries(sides))side.add(new Option(name,key));
 const hint=document.createElement('p');hint.id='kerfHint';hint.setAttribute('aria-live','polite');
 cut.querySelector('.operation-fields').after(hint);
 function refresh(){hint.textContent=cutHint(side.value,width.valueAsNumber);}
 side.onchange=width.oninput=refresh;
 cut.id='operationCutFields';fill.id='operationFillFields';outline.id='operationOutlineFields';
 const help=document.createElement('details'),helpTitle=document.createElement('summary'),note=dialog.querySelector('.small-note');help.className='operation-help';helpTitle.textContent='About these settings';note.before(help);help.append(helpTitle,note);
 const cancel=dialog.querySelector('[data-close-dialog]');cancel.id='cancelOperation';cancel.textContent='Cancel';
 const footer=document.createElement('div');footer.className='dialog-actions';const ok=document.createElement('button');ok.id='confirmOperation';ok.className='primary';ok.textContent='OK';
 $('applyOperation').textContent='Apply';footer.append(cancel,$('applyOperation'),ok);dialog.append(footer);
 const intro=dialog.querySelector('.dialog-heading').nextElementSibling.nextElementSibling;intro.textContent='Apply saves and keeps this dialog open. OK saves and closes. Cancel discards changes since the last Apply.';
 function syncKind(){const kind=$('operationKind').value;cut.hidden=kind!=='cut';fill.hidden=!['fill','fill-line'].includes(kind);outline.hidden=kind!=='fill-line';}
 function write(operation){for(const key of fields){const el=$(field(key));if(key==='airAssist')el.checked=operation[key];else el.value=operation[key]??'';}count.value=operation.tabs?.count??0;gap.value=operation.tabs?.width??1;count.oninput();tabPanel.open=!!operation.tabs;width.value=Math.abs(operation.kerf);side.value=sideOf(operation);travel.checked=!!operation.reverseCut;refresh();syncKind();subtitle.textContent='Layer: '+getLayer().name;}
 function read(){const operation={};for(const key of fields){const el=$(field(key));operation[key]=key==='airAssist'?el.checked:strings.has(key)?el.value:nullable.has(key)&&el.value===''?null:Number(el.value);}setCut(operation,side.value,width.valueAsNumber,travel.checked);if(operation.kind==='cut'&&count.valueAsNumber!==0)operation.tabs={count:count.valueAsNumber,width:gap.valueAsNumber};return validateOperation(operation);}
 function save(close){try{const operation=read();if(!apply(operation))return;write(operation);if(close)dialog.close();}catch(error){onError(error);}}
 $('applyOperation').onclick=()=>save(false);ok.onclick=()=>save(true);$('operationKind').addEventListener('change',syncKind);
 $('convertKerf').onclick=()=>{const value=Number($('kerfOffset').value);if($('kerfOffset').value===''||!Number.isFinite(value)||Math.abs(value)>2.5){onError(new Error('Enter a kerf offset between −2.5 and 2.5 mm.'));return;}width.value=Math.abs(2*value);side.value=value<0?'reverse':'auto';refresh();};
 window.addEventListener('tools-opening',event=>{if(event.detail==='operationDialog'){write(getLayer().operation);$('artworkError').textContent='';}});
 window.addEventListener('tools-closed',event=>{if(event.detail==='operationDialog')write(getLayer().operation);});
 return {read,write,syncKind};
}

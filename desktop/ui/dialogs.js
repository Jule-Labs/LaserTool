// Group infrequent tools without duplicating their controls or state.
(() => {
  const $=id=>document.getElementById(id);
  function dialog(id,title,description,nodes){
    const d=document.createElement('dialog');d.id=id;d.className='tool-dialog';d.setAttribute('aria-labelledby',id+'Title');
    const heading=document.createElement('div');heading.className='dialog-heading';
    const h=document.createElement('h2');h.id=id+'Title';h.textContent=title;
    const close=document.createElement('button');close.textContent='Done';close.dataset.closeDialog=id;
    heading.append(h,close);d.append(heading);
    if(description){const p=document.createElement('p');p.className='muted';p.textContent=description;d.append(p);}
    for(const n of nodes)d.append(n);
    const error=document.createElement('p');error.className='error dialog-error';error.setAttribute('role','alert');d.append(error);
    document.body.append(d);
    const discardFields=()=>window.dispatchEvent(new CustomEvent('tools-closed',{detail:id}));
    close.onclick=()=>{discardFields();d.close();};
    d.addEventListener('cancel',discardFields);
    return d;
  }
  function opener(id,text,parent){const b=document.createElement('button');b.id='open'+id[0].toUpperCase()+id.slice(1);b.textContent=text;b.dataset.openDialog=id;b.setAttribute('aria-haspopup','dialog');b.onclick=()=>{const d=$(id);d.querySelector('.dialog-error').textContent='';window.dispatchEvent(new CustomEvent('tools-opening',{detail:id}));d.showModal();};parent.append(b);return b;}
  const tools=document.createElement('div');tools.className='workspace-tools';document.querySelector('.operations').prepend(tools);
  const quick=document.createElement('div');quick.className='quick-actions';
  for(const id of ['copyParts','pasteParts','duplicate','deleteParts'])quick.append($(id));
  tools.append(quick);
  const part=$('partTools');part.removeAttribute('open');part.querySelector('summary').remove();
  const align=$('alignMode').closest('.transform-tools'),array=$('arrayColumns').closest('.transform-tools');
  const arrangeNodes=[$('margin').closest('.bed-placement'),$('packingGap').closest('.bed-placement'),align,array,$('moveLayout')];
  dialog('arrangeDialog','Arrange parts','Changes apply when you press an action button. Undo is available after closing this dialog.',arrangeNodes);opener('arrangeDialog','Arrange…',tools);
  dialog('transformDialog','Transform selection','Edit the selected parts. Actions are undoable.',[...part.children]);part.remove();opener('transformDialog','Transform…',tools);
  const stockRow=$('applyStock').closest('.bed-placement');$('applyStock').textContent='Use rectangle';
  dialog('stockDialog','Stock & offcuts','Define the usable material separately from your artwork. Coordinates are in workspace millimetres.',[stockRow]);opener('stockDialog','Stock…',tools);
  const recovery=$('recoveryList').closest('.recovery-row');
  dialog('recoveryDialog','Recover a study','Open a locally saved recovery snapshot. Existing unsaved work will ask before being replaced.',[recovery]);opener('recoveryDialog','Recovery…',document.querySelector('.file-row'));
  const operationFields=$('operationKind').closest('.operation-fields'),operationNote=operationFields.nextElementSibling,kerfRow=$('convertKerf').closest('.compact-row');
  const operationHeading=operationFields.previousElementSibling;
  const opSummary=document.createElement('p');opSummary.id='operationSummary';opSummary.className='operation-summary';operationHeading.after(opSummary);
  const opButtons=document.createElement('div');opButtons.className='compact-row';opSummary.after(opButtons);
  dialog('operationDialog','Layer operation','Apply operation saves these settings to the active layer. Closing without applying discards field edits.',[operationFields,kerfRow,operationNote]);opener('operationDialog','Edit operation…',opButtons);
  $('layerRows').before(opButtons,opSummary)
  operationHeading.remove()
  const preset=document.querySelector('.preset-panel');preset.querySelector('summary').remove();
  const presetBody=document.createElement('div');presetBody.className='preset-panel';presetBody.append(...preset.children);preset.remove();
  dialog('presetsDialog','Materials & operation presets','Keep each material batch with its own cutting, engraving and scoring recipes.',[presetBody]);opener('presetsDialog','Materials…',opButtons);
  // Longer reports are available on demand, leaving the selection inspector compact.
  const details=document.createElement('details');details.className='study-details';const summary=document.createElement('summary');summary.textContent='Study details';details.append(summary,$('artworkStatus'));document.querySelector('.operations').append(details);
  document.querySelector('.toolbar > div:last-child').prepend($('fitArtwork'));
  document.querySelector('.canvas-footer > span').textContent='Drag to select · Shift-drag to pan · arrows to nudge';
  // Errors remain visible even while the corresponding modal obscures the inspector.
  new MutationObserver(()=>{for(const d of document.querySelectorAll('.tool-dialog[open]'))d.querySelector('.dialog-error').textContent=$('artworkError').textContent;}).observe($('artworkError'),{childList:true,characterData:true,subtree:true});
})();

import { nestingAllowance } from './nesting.mjs';

export function installNesting({snapshot,setBusy,apply,onError,onSuccess,available}){
  const $=id=>document.getElementById(id),row=document.createElement('section');
  row.className='nesting-tools';
  const heading=document.createElement('h3');heading.textContent='Nest around stationary parts';
  const note=document.createElement('p');note.className='muted';note.textContent='Uses outer shape envelopes; holes and concave recesses stay reserved. Group each part with its holes first. Unselected parts stay fixed, including hidden layers. Rotation uses the option above.';
  const controls=document.createElement('div');controls.className='compact-row';
  const label=document.createElement('label');label.textContent='Search spacing ';
  const spacing=document.createElement('select');spacing.id='nestingStep';spacing.setAttribute('aria-label','Nesting search spacing');
  for(const [value,text]of [[2,'2 mm · normal'],[1,'1 mm · fine'],[.5,'0.5 mm · finer'],[5,'5 mm · quick']]){const o=document.createElement('option');o.value=value;o.textContent=text;spacing.append(o);}
  label.append(spacing);
  const start=document.createElement('button');start.id='nestSelected';start.textContent='Nest selected on stock';
  const cancel=document.createElement('button');cancel.id='cancelNesting';cancel.textContent='Cancel search';cancel.hidden=true;
  const status=document.createElement('p');status.id='nestingStatus';status.className='muted';status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.textContent='Finds a complete layout at original size. Apply is automatic and undoable; finer spacing may find a fit the normal search misses.';
  controls.append(label,start,cancel);row.append(heading,note,controls,status);
  $('packingGap').closest('.bed-placement').after(row);
  $('arrangeSelected').textContent='Arrange in rows';
  let running=null;
  function finish(){if(!running)return;running.worker.terminate();clearTimeout(running.timer);running=null;cancel.hidden=true;setBusy(false);refresh();}
  function stop(){if(!running)return;finish();status.textContent='Search cancelled. Nothing moved.';}
  function refresh(){start.disabled=spacing.disabled=!available()||!!running;}
  cancel.onclick=stop;
  window.addEventListener('tools-closed',event=>{if(event.detail==='arrangeDialog')stop();});
  start.onclick=()=>{
    if(!available()||running)return;
    try{
      if($('margin').value===''||$('packingGap').value==='')throw new Error('Enter a bed margin and part gap.');
      const state=snapshot(),worker=new Worker(new URL('./nesting-worker.mjs',import.meta.url),{type:'module'});
      const allowances=Object.fromEntries([...state.groups,...state.obstacles].map(g=>[g.id,nestingAllowance(g,state.layers.find(l=>l.id===g.layerId)?.operation)]));
      const fail=message=>{if(running?.worker!==worker)return;finish();status.textContent=message;onError(new Error(message));};
      const timer=setTimeout(()=>fail('Search stopped after 30 seconds. Nothing moved. Try fewer parts or a coarser search spacing.'),30000);
      running={worker,timer};setBusy(true);cancel.hidden=false;refresh();status.textContent='Searching… You can cancel or close this dialog; no parts move until a complete result is ready.';
      worker.onerror=event=>{event.preventDefault();fail('Nesting worker failed. Nothing moved. '+event.message);};
      worker.onmessage=({data})=>{
        if(!running||running.worker!==worker)return;
        if(data.error){fail(data.error);return;}
        if(data.progress){const p=data.progress;status.textContent=`Searching order ${p.pass}/${p.passes} · ${p.placed}/${p.total} parts · ${p.candidates.toLocaleString()} positions checked`;return;}
        if(data.result){finish();if(apply(data.result.groups,state.key)){const r=data.result.report;status.textContent=`Nested ${r.parts} part${r.parts===1?'':'s'}; ${r.stationary} stayed fixed. Layout envelope ${r.width.toFixed(1)} × ${r.height.toFixed(1)} mm.${r.limited?' Search budget reached; using the best complete layout found.':''} Undo restores the previous layout.`;onSuccess(status.textContent);}else status.textContent='Could not apply the result. Nothing moved.';}
      };
      worker.postMessage({doc:state.doc,groups:state.groups,stock:state.stock,allowances,options:{margin:Number($('margin').value),gap:Number($('packingGap').value),allowRotation:$('packingRotation').checked,step:Number(spacing.value),obstacles:state.obstacles}});
    }catch(error){finish();onError(error);status.textContent=error.message;}
  };
  refresh();return {refresh};
}

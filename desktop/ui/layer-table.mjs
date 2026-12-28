const $=id=>document.getElementById(id);
const modes={unassigned:'Unset',cut:'Cut',score:'Score',fill:'Fill','fill-line':'Fill + line'};
const fill=op=>op.kind.startsWith('fill');
export function installLayers(layout,edit){
  const d=document.createElement('dialog');
  d.id='layerTable';d.className='tool-dialog';d.setAttribute('aria-label','Layer table');
  d.innerHTML=`
    <div class="dialog-heading"><h2>Layer table</h2><button data-close-dialog="layerTable">Cancel</button></div>
    <p>Workshop operations in output order. Interval sets the spacing between fill lines. Use Edit operation for separate outline settings.</p>
    <form><div class="layer-scroll"><table><thead><tr>
      <th>Color</th><th>Layer</th><th>Output</th><th>Mode</th><th>mm/min</th>
      <th>Power %</th><th>Air</th><th>Passes</th><th>Interval mm</th>
    </tr></thead><tbody></tbody></table></div>
    <p class="muted">Output includes hidden layers when checked. DAT outlines use only the output selection. Miyachi controller parameters are separate.</p>
    <p class="dialog-error error" role="alert"></p>
    <button class="primary" id="applyLayers">Apply layers</button></form>`;
  document.body.append(d);
  d.querySelector('[data-close-dialog]').onclick=()=>d.close();
  const body=d.querySelector('tbody');
  $('editLayers').onclick=()=>{
    body.replaceChildren();
    d.querySelector('.dialog-error').textContent='';
    for(const [i,l] of layout().layers.entries()){
      const row=body.insertRow(),op=l.operation;
      function field(key,value,type,attrs={}){
        const el=document.createElement(type==='select'?'select':'input');
        if(type==='select'){
          for(const [k,v] of Object.entries(modes))el.add(new Option(v,k));
        }else el.type=type;
        el.name=key;el.setAttribute('aria-label','Layer '+(i+1)+' '+key);
        if(type==='checkbox')el.checked=value;
        else el.value=value??'';
        Object.assign(el,attrs);row.insertCell().append(el);return el;
      }
      field('color',l.color,'color');
      field('name',l.name,'text',{required:true,maxLength:80});
      field('include',l.include,'checkbox');
      const kind=field('kind',op.kind,'select');
      field('speed',op.speed,'number',{step:'any',min:0,max:100000});
      field('power',op.power,'number',{step:'any',min:0,max:100});
      field('airAssist',op.airAssist,'checkbox');
      field('passes',op.passes,'number',{required:true,min:1,max:100});
      const interval=field('interval',op.interval,'number',{required:true,step:'any',min:.01,max:10});
      kind.onchange=()=>{interval.disabled=!fill({kind:kind.value})};
      kind.onchange();
    }
    d.showModal();
  };
  d.querySelector('form').onsubmit=e=>{
    e.preventDefault();
    edit(()=>{
      for(const [i,l] of layout().layers.entries()){
        const find=key=>body.rows[i].querySelector('[name="'+key+'"]');
        l.color=find('color').value;l.name=find('name').value;l.include=find('include').checked;
        const op=l.operation;
        op.kind=find('kind').value;op.airAssist=find('airAssist').checked;
        for(const k of ['power','speed','passes','interval']){
          const input=find(k);
          if(!input.disabled)op[k]=input.value===''?null:input.valueAsNumber;
        }
      }
    });
    if(!$('artworkError').textContent)d.close();
    else d.querySelector('.dialog-error').textContent=$('artworkError').textContent;
  };
  return (active,disabled)=>{
    $('editLayers').disabled=disabled;
    const rows=$('layerRows');
    rows.replaceChildren(...layout().layers.map((l,i)=>{
      const b=document.createElement('button'),op=l.operation;
      b.disabled=disabled;b.style.borderLeftColor=l.color;
      b.setAttribute('aria-pressed',String(l.id===active));
      const title=document.createElement('strong'),meta=document.createElement('span');
      title.textContent=(i+1)+' · '+l.name+' · '+modes[op.kind]+(l.include?'':' · Output off');
      meta.textContent=(op.speed??'—')+' mm/min · '+(op.power??'—')+'% · ×'+op.passes+(op.airAssist?' · Air':'')+(fill(op)?' · '+op.interval+' mm':'');
      b.append(title,meta);
      b.onclick=()=>{$('layerList').value=l.id;$('layerList').onchange()};
      return b;
    }));
  };
}

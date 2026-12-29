import { sides, sideOf, setCut, cutSummary, cutHint } from './kerf.mjs';
const $=id=>document.getElementById(id);
const modes={unassigned:'Unset',cut:'Cut',score:'Score',fill:'Fill','fill-line':'Fill + line'};
const fill=op=>op.kind.startsWith('fill');
export function installLayers(layout,edit){
  const d=document.createElement('dialog');
  d.id='layerTable';d.className='tool-dialog';d.setAttribute('aria-label','Layer table');
  d.innerHTML=`
    <div class="dialog-heading"><h2>Layer table</h2><button data-close-dialog="layerTable">Cancel</button></div>
    <p>Passes repeat contours or fills. Runs repeat a complete layer, including its outline stage. Counts include the first run. Cooling occurs only between runs.</p>
    <form><div class="layer-scroll"><table><thead><tr>
      <th>Color</th><th>Layer</th><th>Output</th><th>Mode</th><th>mm/min</th>
      <th>Power %</th><th>Air</th><th>Passes</th><th>Interval mm</th><th>Full kerf mm</th><th>Beam side</th><th>Runs</th><th>Cool (s)</th><th>Cool air</th><th>Sweep mm/min</th>
    </tr></thead><tbody></tbody></table></div>
    <fieldset class="repeatProgram"><legend>Whole program</legend>
    <label>Runs <input id="programRuns" type="number" min="1" max="100" required></label>
    <label>Cool between runs (s) <input id="programCool" type="number" min="0" max="3600" step="0.001" required></label>
    <label><input id="programAir" type="checkbox"> Cooling air</label>
    <output id="coolTotal"></output></fieldset>
    <p class="muted">Optional sweep retraces the layer in reverse with air on and beam off, then waits for Cool (s). Leave sweep blank for a stationary wait. Air uses M8/M9, with flow set at the machine. Hidden layers run if Output is checked. Use Preview and GRBL export for timed jobs.</p>
    <p class="dialog-error error" role="alert"></p>
    <button class="primary" id="applyLayers">Apply layers</button></form>`;
  document.body.append(d);
  d.querySelector('[data-close-dialog]').onclick=()=>d.close();
  const body=d.querySelector('tbody');
  $('editLayers').onclick=()=>{
    body.replaceChildren();
    $('programRuns').value=layout().repeat?.count??1;
    $('programCool').value=layout().repeat?.seconds??0;
    $('programAir').checked=!!layout().repeat?.air;
    d.querySelector('.dialog-error').textContent='';
    for(const [i,l] of layout().layers.entries()){
      const row=body.insertRow(),op=l.operation;
      function field(key,value,type,attrs={}){
        const el=document.createElement(type==='select'?'select':'input');
        if(type==='select'){
          for(const [k,v] of Object.entries(key==='kerfSide'?sides:modes))el.add(new Option(v,k));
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
      const width=field('kerf',Math.abs(op.kerf),'number',{required:true,step:'any',min:0,max:5});
      const side=field('kerfSide',sideOf(op),'select');
      side.onchange=width.oninput=()=>{side.title=width.title=cutHint(side.value,width.valueAsNumber)};
      side.onchange();
      field('runs',l.repeat?.count??1,'number',{required:true,min:1,max:100});
      field('cool',l.repeat?.seconds??0,'number',{required:true,min:0,max:3600,step:.001});
      field('coolAir',!!l.repeat?.air,'checkbox');
      field('sweep',l.repeat?.sweep??'','number',{step:'any',min:1,max:100000,placeholder:'Off'});
      kind.onchange=()=>{width.disabled=side.disabled=kind.value!=='cut';interval.disabled=!fill({kind:kind.value})};
      kind.onchange();
    }
    update();d.showModal();
  };
  const fields=row=>['runs','cool','coolAir','sweep'].map(key=>row.querySelector('[name="'+key+'"]'));
  const program=[$('programRuns'),$('programCool'),$('programAir')];
  function update(){
    function delay([runs,cool,air,sweep]){
      cool.disabled=!(runs.valueAsNumber>1);
      if(sweep)sweep.disabled=cool.disabled;
      const moving=sweep?.valueAsNumber>0;
      if(moving)air.checked=true;
      air.disabled=cool.disabled||moving||!(cool.valueAsNumber>0);
      return cool.disabled?0:(runs.valueAsNumber-1)*cool.valueAsNumber;
    }
    let sum=delay(program),sweeping=false;
    for(const [i,row] of [...body.rows].entries()){
      const seconds=delay(fields(row));
      if(row.querySelector('[name=include]').checked&&layout().groups.some(g=>!g.construction&&g.layerId===layout().layers[i].id)){
        sum+=program[0].valueAsNumber*seconds;
        const [runs,,,sweep]=fields(row);
        if(runs.valueAsNumber>1&&sweep.valueAsNumber>0)sweeping=true;
      }
    }
    $('coolTotal').textContent=Number.isFinite(sum)&&sum>=0?Number(sum.toFixed(3))+' s scheduled cooling'+(sweeping?' + sweeps':''):'Check times';
  }
  function save(target,[runs,cool,air,sweep]){
    if(runs.valueAsNumber===1)delete target.repeat;
    else target.repeat={count:runs.valueAsNumber,seconds:cool.valueAsNumber,air:air.checked&&(cool.valueAsNumber>0||!!sweep?.value),...(sweep?.value?{sweep:sweep.valueAsNumber}:{})};
  }
  d.querySelector('form').oninput=update;
  d.querySelector('form').onsubmit=e=>{
    e.preventDefault();
    edit(()=>{
      save(layout(),program);
      for(const [i,l] of layout().layers.entries()){
        const find=key=>body.rows[i].querySelector('[name="'+key+'"]');
        save(l,fields(body.rows[i]));
        l.color=find('color').value;l.name=find('name').value;l.include=find('include').checked;
        const op=l.operation;
        op.kind=find('kind').value;
        setCut(op,find('kerfSide').value,find('kerf').valueAsNumber,op.reverseCut);
        op.airAssist=find('airAssist').checked;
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
    $('editLayers').textContent=layout().repeat?'Layers · '+layout().repeat.count+' program runs · '+layout().repeat.seconds+' s cooling':'Layers & repeats…';
    const rows=$('layerRows');
    rows.replaceChildren(...layout().layers.map((l,i)=>{
      const b=document.createElement('button'),op=l.operation;
      b.disabled=disabled;b.style.borderLeftColor=l.color;
      b.setAttribute('aria-pressed',String(l.id===active));
      const title=document.createElement('strong'),meta=document.createElement('span');
      title.textContent=(i+1)+' · '+l.name+' · '+modes[op.kind]+(l.include?'':' · Output off');
      meta.textContent=(op.speed??'—')+' mm/min · '+(op.power??'—')+'% · ×'+op.passes+(l.repeat?' · '+l.repeat.count+' runs · '+l.repeat.seconds+' s cool':'')+(op.airAssist?' · Air':'')+(fill(op)?' · '+op.interval+' mm':'');
      meta.textContent+=cutSummary(op);
      b.append(title,meta);
      b.onclick=()=>{$('layerList').value=l.id;$('layerList').onchange()};
      return b;
    }));
  };
}

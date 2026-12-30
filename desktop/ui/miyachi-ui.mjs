import {profileNotes,choices,fillKeys,profileLabels,slotLabel,displayRange,lensHint,parallelHatch} from './winlase-profile.mjs';
import {study} from './galvo-study.mjs';
import {fields,settings,exchangePen} from './miyachi-fields.mjs';
import {trajectory} from './miyachi-plan.mjs';
const $=id=>document.getElementById(id);
const labels={Profiles:'Marking profiles',Fill:'Fill',Object:'Object & notes',Job:'Job',MotorSettingsProfile:'Motion',Laser:'Laser driver',Lens:'Lens & correction'};
const friendly=k=>k.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/([A-Z])([A-Z][a-z])/g,'$1 $2');
export function installMiyachi(current,activeLayer,commit,plannedDefault=()=>false){
  const d=document.createElement('dialog');
  d.className='tool-dialog';d.id='miyachi';d.setAttribute('aria-labelledby','miTitle');
  d.innerHTML=`
  <div class="dialog-heading"><div><h2 id="miTitle">Miyachi <span>ML-7320D · LEC-1</span></h2></div><button id="miClose" data-close-dialog="miyachi">Close</button></div>
  <div class="mi-grid"><div class="mi-view">
   <div class="mi-bar"><select id="miSource" aria-label="Path source"><option value="outline">Artwork outlines</option><option value="planned">Workshop toolpaths</option><option value="hatch">Native hatch + outlines</option></select>
    <select id="miUnits" aria-label="Preview ruler"><option value="mm">mm · model</option><option value="bits">Bits</option><option value="hundred">Bits × 100</option></select>
    <select id="miMode"  aria-label="Trace mode"><option>Red dot</option><option>Frame</option><option>Time study</option><option>Coverage</option></select></div>
   <div class="mi-screen"><canvas id="miCanvas" aria-label="Red dot simulation from decoded DAT"></canvas><span id="miCursor"></span><span id="miScale"></span></div>
   <div class="mi-bar"><button id="miPlay" class="primary">Play</button><input id="miSeek" aria-label="Path progress" type="range" min="0" max="10000" value="0">
    <select id="miSpeed" aria-label="Playback speed"><option value=".25">¼×</option><option value=".5">½×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option></select></div>
   <details id="miModel" hidden><summary>Simulation assumptions · independent of DAT</summary>
   <div class="mi-model">${[['mark','Mark mm/s',150],['jump','Jump mm/s',500],['frequency','Pulse kHz',20],['spot','Spot µm',40],['join','Join µs',0],['end','End µs',0],['settle','Jump µs',0]].map(([k,label,value])=>`<label>${label}<input type="number" step="any" min="0" data-study="${k}" value="${value}"></label>`).join('')}</div>
   <p>One traversal at constant speed from the first point. No acceleration, initial travel, laser switching or device scheduling. Coverage adds repeated strokes at screen resolution, with a minimum 1 px spot. It does not predict heat or removal.</p></details>
   <div id="miTimes" role="status"></div>
   <div id="miInfo"></div><div class="error" role="status" id="miRange" hidden></div>
   <button id="miRetry" hidden>Rebuild preview</button><p class="muted" id="miExplain"></p>
  </div>
  <div class="mi-controls"><div class="mi-bar"><select id="miSection" aria-label="Settings section"></select><select id="miSlot" aria-label="Current profile"></select></div>
   <select id="miLayer" aria-label="Miyachi layer"></select>
   <input type="search" id="miFilter" placeholder="Filter settings" aria-label="Filter settings">
   <button id="miHatch" hidden>Copy spacing, slope and order to layer fill</button>
   <button id="miExchange"  hidden>Swap with Pen 0</button>
   <button id="miLens"  hidden>Copy profile lens into study settings</button><div id="miFields"></div><p id="miHelp" class="muted"></p>
  </div></div>
  <div class="dialog-error error" role="alert"></div>
  <div id="miResult" role="status"></div>
  <div class="mi-actions"><div><b>Offline only · Keep test files off the controller.</b><br>Export rebuilds outlines with marking flags off. Use a new filename.</div>
  <button id="miApply">Apply to study</button><button id="miExport" class="primary">Export test DAT…</button></div>`;
  document.body.append(d);
  const c=$('miCanvas'),ctx=c.getContext('2d'),bg=document.createElement('canvas'),g=bg.getContext('2d');
  let draft,data,track,raf,last,fraction=0,project,busy=false,dirty=false;
  for(const [key,text] of Object.entries(labels))$('miSection').add(new Option(text,key));
  for(let i=0;i<8;i++)$('miSlot').add(new Option('Pen '+i,String(i)));
  function report(msg,bad=false){$('miResult').textContent=msg;$('miResult').classList.toggle('error',bad)}
  function checkDraft(){
    settings(draft.miyachi,true);
    for(const layer of draft.layers){
      settings(layer.miyachi,false);
      const count=layer.miyachi?.['Object.NumPasses'];
      if(layer.miyachi?.['Object.MarkPassMode']===1&&!(count>=1&&count<=32767))
        throw Error(layer.name+' · Enter 1–32,767 passes for Mark multiple times.');
    }
  }
  function showFields(){
    const section=$('miSection').value,slot=$('miSlot').value,global=['Laser','Lens','Job'].includes(section);
    const target=global?draft:draft.layers[Number($('miLayer').value)];
    $('miLens').hidden=section!=='Lens';$('miLayer').hidden=global;$('miSlot').hidden=section!=='Profiles';
    $('miHelp').textContent=['Laser','Lens'].includes(section)?'Study notes only. Raw driver fields vary by hardware. These values never configure a device or enter the DAT.':'Raw WinLase values · leave unknowns blank. Stored with the study and test DAT. They do not generate paths or control playback.';
    const mode=target.miyachi?.['Object.MarkPassMode'];
    for(const [i,opt] of [...$('miSlot').options].entries())opt.textContent=slotLabel(mode,i);
    $('miHatch').hidden=section!=='Fill'||!['fill','fill-line'].includes(target.operation?.kind);
    $('miExchange').hidden=section!=='Profiles'||slot==='0'||mode>=2;
    const updateHelp=()=>{
      if(section==='Profiles'){
        const outside=mode>=2&&mode<=4&&Number(slot)>=mode;
        const cycle=outside?'Stored outside this cycle. ':mode>=2&&mode<=4?'One cycle uses '+mode+' profiles in order. ':'';
        $('miHelp').textContent=cycle+profileNotes(target.miyachi,slot)+' Offline preview traces each path once without wobble. Power assumes a percent driver.';
      }else if(section==='Fill'){
        const style=target.miyachi?.['Object.MarkFillStyle'];
        const note=['Parallel strokes run in one direction.','Crosshatch uses both slopes.','Bidirectional strokes alternate direction.'][style]??'';
        $('miHelp').textContent=note+' Choose Native hatch + outlines to generate strokes. Workshop copy supports parallel spacing, slope and order only.';
      }
    };
    updateHelp();
    const list=$('miFields');list.replaceChildren();
    const profileKeys=[...Object.keys(profileLabels).filter(key=>key in fields.Profiles),
      ...Object.keys(fields.Profiles).filter(key=>!(key in profileLabels))];
    const keys=section==='Profiles'?['MarkPassMode','NumPasses',...profileKeys]:
      section==='Fill'?fillKeys:Object.keys(fields[section]).filter(k=>section!=='Object'||(!fillKeys.includes(k)&&!['MarkPassMode','NumPasses'].includes(k)));
    for(const key of keys){
      const group=section==='Fill'||(section==='Profiles'&&['NumPasses','MarkPassMode'].includes(key))?'Object':section;
      const type=fields[group][key];
      const name=group+'.'+key+(group==='Profiles'?'.'+slot:'');
      const caption=(!global&&profileLabels[key])||friendly(key);
      if(!(caption+key).replaceAll(' ','').toLowerCase().includes($('miFilter').value.toLowerCase().replaceAll(' ','')))continue;
      const options=choices[key],current=target.miyachi?.[name];
      const label=document.createElement('label'),input=document.createElement(type==='bool'||options?'select':'input');
      label.textContent=caption;input.dataset.field=name;input.title=key+' · '+type;input.setAttribute('aria-label',caption);
      if(options){
        input.add(new Option('Unset',''));
        options.forEach((v,i)=>input.add(new Option(v,String(i))));
        if(current!==undefined&&options[current]===undefined)input.add(new Option('Raw '+current,String(current)));
      }else if(type==='bool'){
        const labels=key==='MarkFillFirst'?['Outline then fill','Fill then outline']:['No','Yes'];
        input.add(new Option('Unset',''));
        input.add(new Option(labels[0],'false'));input.add(new Option(labels[1],'true'));
      }else if(type==='utf16le'){input.maxLength=2048;input.placeholder='Unset'}
      else {input.type='number';input.step=type.startsWith('float')?'any':'1';input.placeholder='Unset'}
      if(key==='MarkFillSlope1'||key==='MarkFillSlope2'){
        input.min=-90;input.max=90;input.title='WinLase Practice accepts whole degrees from −90 to 90';
      }
      if(key==='NumPasses'){
        input.readOnly=mode!==1;
        if(mode===1){input.min=1;input.max=32767}
        input.title=mode>=2&&mode<=4?'One cycle using '+mode+' profiles':'Editable in Mark multiple times mode';
      }
      input.value=key==='NumPasses'&&(mode===0||mode>=2&&mode<=4)?1:current??'';
      const hint=document.createElement('small');
      const updateHint=()=>{hint.textContent=input.type==='number'&&(input.validity.rangeOverflow||input.validity.rangeUnderflow)?
        'Range '+input.min+' to '+input.max:lensHint(key,target.miyachi?.[name],data?.fieldUnits?data.scale:null)};
      updateHint();
      input.oninput=()=>{
        const v=input.value;target.miyachi??={};
        if(!v&&!input.validity.badInput)delete target.miyachi[name];
        else target.miyachi[name]=type==='bool'?v==='true':type==='utf16le'?v:options?Number(v):input.valueAsNumber;
        if(key==='MarkPassMode'){
          if(v==='0'||Number(v)>=2)target.miyachi['Object.NumPasses']=1;
          if(v==='1'&&!(target.miyachi['Object.NumPasses']>0))target.miyachi['Object.NumPasses']=1;
          $('miSlot').value='0';showFields();
        }
        if(section==='Fill' && $('miSource').value==='hatch'){
          stop();data=track=null;c.width=c.width;$('miRetry').hidden=false;lock(false);
          $('miScale').textContent=$('miCursor').textContent=$('miTimes').textContent='';
          $('miInfo').textContent='Fill changed · Rebuild preview before export';
        }
        dirty=true;updateHint();if(key!=='MarkPassMode')updateHelp();
        try{settings(target.miyachi,global);report('Changes pending · Apply to keep them in this study.')}
        catch(err){report(err.message,true)}
      };
      label.append(input,hint);list.append(label);
    }
    if(!list.children.length)list.textContent='No matching settings.';
    list.scrollTop=0;
  }
  for(const id of ['miSection','miLayer','miSlot'])$(id).onchange=()=>{$('miFilter').value='';showFields()};
  $('miFilter').oninput=showFields;
  $('miHatch').onclick=async()=>{
    if(busy)return;
    try{
      const layer=draft.layers[Number($('miLayer').value)];
      const {scale,fieldUnits}=data??await window.laserTool.study('optics-info');
      if(!d.open||draft?.layers[Number($('miLayer').value)]!==layer)return;
      const next=parallelHatch(layer,scale);
      const note=fieldUnits?'selected lens':'assumed model scale';
      if(!confirm('Set '+layer.name+' to '+next.interval.toFixed(5)+' mm spacing at '+next.scanAngle+'°'+
        (next.kind==='fill-line'?' · '+next.order:'')+' using '+scale+' bits/mm ('+note+')? Apply to study will update the shared layer operation.'))return;
      layer.operation=next;dirty=true;
      $('miSource').value='planned';await request(false);
      if(data)report('Fill geometry copied to the draft. Apply to study to keep it.');
    }catch(err){report(err.message,true)}
  };
  $('miExchange').onclick=()=>{
    if(busy)return;
    try{
      const layer=draft.layers[Number($('miLayer').value)],slot=Number($('miSlot').value);
      layer.miyachi=exchangePen(layer.miyachi,slot);
      dirty=true;showFields();
      report('Swapped profiles on '+layer.name+'. Apply to keep the change.');
    }catch(err){report(err.message,true)}
  };
  $('miLens').onclick=async()=>{
    if(busy)return;
    lock(true);
    try{
      const notes=await window.laserTool.study('optics-notes');
      if(Object.keys(notes).some(k=>draft.miyachi?.[k]!==undefined&&draft.miyachi[k]!==notes[k])&&!confirm('Replace the four lens reference fields in this draft?'))return;
      draft.miyachi={...draft.miyachi,...notes};dirty=true;$('miFilter').value='';showFields();
      report('Copied filename, aperture, focal length and K factor. Apply to study to keep them.');
    }catch(e){report(e.message,true)}
    finally{lock(false)}
  };
  function stop(){cancelAnimationFrame(raf);raf=null;last=null;$('miPlay').textContent='Play'}
  function ruler(){
    const unit=$('miUnits').value;
    if(unit==='mm')return {factor:1,label:data.fieldUnits?'mm · lens':'mm · model'};
    return unit==='bits'?{factor:data.scale,label:'bits'}:{factor:data.scale/100,label:'bits × 100'};
  }
  $('miUnits').onchange=plot;
  function plot(){
    if(!track||!d.open)return;
    const w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;
    const ratio=window.devicePixelRatio||1;
    c.width=bg.width=Math.round(w*ratio);c.height=bg.height=Math.round(h*ratio);
    g.setTransform(ratio,0,0,ratio,0,0);
    const {width,height}=data.bounds,s=Math.min((w-54)/(width||1e-6),(h-64)/(height||1e-6));
    project=(x,y)=>[w/2+x*s,h/2-y*s];
    const {factor,label}=ruler(),ideal=60*factor/s;
    const base=10**Math.floor(Math.log10(ideal));
    const step=base*[1,2,5,10].find(v=>v*base>=ideal)/factor;
    g.strokeStyle='#213430';g.lineWidth=.6;g.beginPath();
    for(let i=0;i<w/2;i+=step*s)for(const x of [w/2-i,w/2+i]){g.moveTo(x,0);g.lineTo(x,h)}
    for(let i=0;i<h/2;i+=step*s)for(const y of [h/2-i,h/2+i]){g.moveTo(0,y);g.lineTo(w,y)}
    g.stroke();$('miScale').textContent='Grid '+Number((step*factor).toPrecision(3))+' '+label;
    $('miScale').title=displayRange(data.bounds,factor,1)+' '+label;
    if($('miUnits').value!=='mm'){
      g.fillStyle='#b5cfc4';g.font='10px monospace';g.textAlign='center';
      for(let i=0;i<w/2-12;i+=step*s)for(const sign of i?[1,-1]:[1])
        g.fillText(String(Number((sign*i*factor/s).toPrecision(4))),w/2+sign*i,12);
      g.textAlign='left';
      for(let i=0;i<h/2-22;i+=step*s)for(const sign of i?[1,-1]:[1])
        g.fillText(String(Number((sign*i*factor/s).toPrecision(4))),4,h/2-sign*i+3);
    }
    function strokes(lines,color){
      g.strokeStyle=color;g.lineWidth=1.35;g.beginPath();
      for(const line of lines)for(const [i,p] of line.entries())g[i?'lineTo':'moveTo'](...project(...p));
      g.stroke();
    }
    if(track.coverage){
      g.save();g.globalCompositeOperation='lighter';
      g.lineWidth=Math.max(1,track.spot*s/1000);g.lineCap='butt';g.strokeStyle='rgba(255,126,40,0.28)';
      for(const line of data.lines){
        g.beginPath();
        for(const [i,p] of line.entries())g[i?'lineTo':'moveTo'](...project(...p));
        g.stroke();
      }
      g.restore();paint();return;
    }
    if(data.original)strokes(data.original,'#efac50');
    if(track.lines!==data.lines)strokes(data.lines,'#536862');
    strokes(track.lines,'#98cfb9');paint()
  }
  function paint(){
    if(!track||!project)return;
    const {x,y,skip,phase}=track.sample(fraction),[a,b]=project(x,y),r=window.devicePixelRatio||1;
    ctx.resetTransform();ctx.clearRect(0,0,c.width,c.height);ctx.drawImage(bg,0,0);ctx.scale(r,r);
    ctx.beginPath();ctx.arc(a,b,skip?3:5,0,2*Math.PI);
    ctx.shadowColor='#ff2917';ctx.shadowBlur=skip?0:14*r;ctx.fillStyle=skip?'#8aaba4':'#ff3026';ctx.fill();
    if(!skip){ctx.beginPath();ctx.arc(a,b,2,0,2*Math.PI);ctx.fillStyle='#fff4c9';ctx.fill()}
    $('miCursor').textContent=(phase?phase+'  ':skip?'Jump  ':'Trace  ')+(x*ruler().factor).toFixed(2)+' / '+(y*ruler().factor).toFixed(2)+' '+ruler().label;
    $('miSeek').value=Math.round(fraction*10000);
  }
  function tick(now){
    if(last!==null)fraction+=Math.min(now-last,100)*Number($('miSpeed').value)/(track.times?track.total*1000:12000);
    last=now;fraction=Math.min(1,fraction);paint();
    if(fraction>=1)stop();else raf=requestAnimationFrame(tick)
  }
  $('miPlay').onclick=()=>{if(raf)return stop();if(!track)return;if(fraction>=1)fraction=0;$('miPlay').textContent='Pause';raf=requestAnimationFrame(tick)};
  $('miSeek').oninput=()=>{stop();fraction=Number($('miSeek').value)/10000;paint()};
  function trace(){
    stop();fraction=0;
    const mode=$('miMode').selectedIndex;
    $('miModel').hidden=mode<2;
    $('miTimes').textContent='';
    if(mode<2)track=trajectory(data.lines,mode===1);
    else {
      const inputs=Object.fromEntries([...d.querySelectorAll('[data-study]')].map(el=>[el.dataset.study,el.valueAsNumber]));
      try{
        track=study(data.lines,{...inputs,connected:data.connected});
        track.coverage=mode===3;track.spot=inputs.spot;
        const t=track.times,ms=n=>(1000*n).toFixed(2);
        $('miTimes').textContent=(track.coverage?'Brighter = more passes · ':'')+
          ms(track.total)+' ms nominal · mark '+ms(t.mark)+' · jump '+ms(t.jump)+' · joins '+ms(t.join)+
          ' · ends '+ms(t.end)+' · settle '+ms(t.settle)+' ms · pitch '+track.pitch.toFixed(2)+' µm · overlap '+(100*track.overlap).toFixed(1)+'%';
      }catch(err){
        track=null;c.width=c.width;$('miCursor').textContent=$('miScale').textContent='';
        $('miTimes').textContent=err.message;
      }
    }
    $('miPlay').disabled=$('miSeek').disabled=!track;
    if(track)plot()
  }
  $('miModel').oninput=()=>{if(data)trace()};
  $('miMode').onchange=()=>{if(data)trace()};
  new ResizeObserver(plot).observe(c);
  function lock(value){
    busy=value;
    for(const input of d.querySelectorAll('.mi-controls input,.mi-controls select'))input.disabled=value;
    for(const id of ['miSource','miApply','miClose','miLens','miExchange','miHatch'])$(id).disabled=value;
    for(const id of ['miPlay','miSeek'])$(id).disabled=value||!track;
    for(const id of ['miMode','miExport','miUnits'])$(id).disabled=value||!data;
    for(const el of d.querySelectorAll('[data-study]'))el.disabled=value;
  }
  async function request(save){
    stop();lock(true);report('');
    const planned=$('miSource').value==='planned',generateHatch=$('miSource').value==='hatch';
    try{
      if(!save){
        $('miRange').hidden=$('miRetry').hidden=true;
        $('miTimes').textContent='';$('miModel').hidden=true;data=track=null;c.width=c.width;$('miScale').textContent=$('miCursor').textContent='';
        $('miInfo').textContent='Reading back test geometry…';
        $('miExplain').textContent=(generateHatch?'Experimental managed fill on every included layer. Use closed outlines only. Nested contours alternate solid and empty. Workshop operations are omitted.':planned?'Workshop operations supply paths, passes and fills. Travel is replaced by direct jumps.':'Transformed outlines on included layers, including hidden layers. Workshop fills and passes are omitted.')+' Artwork is centred. Playback is illustrative. Grey dots indicate jumps.';
      }
      const result=await window.laserTool.study(save?'export-dat':'preview-dat',{layout:draft,planned,generateHatch});
      if(save){if(result)report('Saved '+result.name+' · '+result.bytes.toLocaleString()+' bytes.');return}
      data=result;$('miUnits').options[0].textContent=result.fieldUnits?'mm · lens':'mm · model';showFields();trace();$('miExplain').textContent+=' '+data.units+' · Setup → Lens tables to change.';
      $('miRange').hidden=!data.rangeWarning;
      $('miRange').textContent=data.rangeWarning?'Raw coordinates exceed signed 16-bit range at this scale. The displayed geometry cannot be assumed to match controller motion.':'';
      const {width,height,count}=data.bounds;
      if(data.original)$('miExplain').textContent+=' Amber shows original paths under green output. Removed '+(data.original.reduce((n,l)=>n+l.length,0)-count)+' samples.';
      $('miInfo').textContent=width.toFixed(2)+' × '+height.toFixed(2)+(data.fieldUnits?' mm (lens) · ':' mm (model) · ')+data.lines.length+(data.lines.length===1?' path · ':' paths · ')+count.toLocaleString()+' points · DAT read-back verified';
      $('miInfo').textContent+=' · '+displayRange(data.bounds,data.scale)+' (bits × 100)';
    }catch(err){
      if(!save){$('miRetry').hidden=false;$('miInfo').textContent='Preview unavailable';data=track=null}
      report(err.message,true)
    }finally{lock(false)}
  }
  $('miRetry').onclick=()=>request(false);
  $('miSource').onchange=()=>request(false);
  $('miExport').onclick=()=>request(true);
  $('miApply').onclick=()=>{
    try{
      checkDraft();
      commit(draft);dirty=false;report('Applied. Save the study to keep these settings on disk.')
    }catch(err){report(err.message,true)}
  };
  $('openMiyachi').onclick=()=>{
    dirty=false;draft=structuredClone(current());$('miLayer').replaceChildren();
    draft.layers.forEach((l,i)=>$('miLayer').add(new Option(l.name+(l.include?'':' · excluded'),String(i),false,l.id===activeLayer())));
    for(const id of ['miSource','miMode','miSlot','miSection'])$(id).selectedIndex=0;
    $("miSource").selectedIndex=plannedDefault()?1:0;
    $("miFilter").value="";showFields();d.showModal();request(false)
  };
  $('miClose').onclick=()=>{if(!busy&&(!dirty||confirm('Discard unapplied Miyachi settings?')))d.close()};
  d.oncancel=e=>{e.preventDefault();$('miClose').click()};
  d.onclose=()=>{stop();track=data=draft=null};
}

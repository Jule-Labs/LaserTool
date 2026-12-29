import {renderOrder} from './release-order.mjs';
import {scanPlayback} from './scan-playback.mjs'
import {timeline,timingView} from './timing.mjs';
import {renderCapabilities} from './job-review.mjs';
import {arcSummary} from './arc-export.mjs';
import {diagnosticView,drawDiagnostic,hasDiagnosticLocation} from './diagnostics.mjs';
// Only renders the immutable backend result. Never derives paths from the editor.
export function previewUI(getLayout, canBuild, setBusy, navigate,bed,getProfile) {
  const $=id=>document.getElementById(id), canvas=$('previewCanvas'),ctx=canvas.getContext('2d');
  const timing=timingView(draw);
  let focus=null,scan=null;
  let result=null,revision=0,frame=null,segments=[],total=0,bounds=null,allBounds=null,jobBounds=null,zoom=1,pan={x:0,y:0},drag=null;
  function stop(){if(frame!==null)cancelAnimationFrame(frame);frame=null;$('playPreview').textContent='Play';}
  function explainBlocker(d){
    for(const id of ['previewBlocker','modalBlocker']){
      const box=$(id)
      box.replaceChildren()
      box.hidden=!d
      if(!d)continue
      const text=document.createElement('span')
      text.textContent='Playback blocked · '+d.message
      box.append(text)
      const action=d.target?.setting
      const label={operation:'Edit operation',stock:'Edit stock',placement:'Check placement',layers:'Layer settings',repair:'Gap repair'}[action]
      if(!label)continue
      const button=document.createElement('button')
      button.textContent=label
      button.onclick=()=>{
        if(!result||!canBuild())return
        if($('previewDialog').open)$('previewDialog').close()
        navigate(d,result.resolvedOffset,action)
      }
      box.append(button)
    }
  }
  function invalidate(){scan=null;explainBlocker(null);$('releaseOrder').hidden=true;$('releaseOrder').replaceChildren();$('auditLinear').hidden=true;$('auditResult').textContent='';timing.reset();$('capabilityReport').hidden=true;$('capabilityReport').replaceChildren();$('previewArcs').checked=false;clearFocus();revision++;stop();result=null;segments=[];$('previewDialog').close();$('showPreview').disabled=true;$('exportPlan').disabled=true;$('exportGcode').disabled=true;$('loadLab').disabled=true;$('loadFrame').disabled=true;$('previewSummary').textContent='Preview needs rebuilding after edits.';$('previewDiagnostics').replaceChildren();}
  function draw(){
    if(!result||!bounds||!$('previewDialog').open)return;
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=devicePixelRatio;canvas.width=w*dpr;canvas.height=h*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    const scale=zoom*Math.min((w-40)/Math.max(1,bounds.maxX-bounds.minX),(h-40)/Math.max(1,bounds.maxY-bounds.minY));
    const screen=p=>({x:w/2+pan.x+(p.x-(bounds.minX+bounds.maxX)/2)*scale,y:h/2+pan.y-(p.y-(bounds.minY+bounds.maxY)/2)*scale});
    const corner=screen({x:0,y:bed.height});ctx.strokeStyle='#365044';ctx.lineWidth=1;ctx.strokeRect(corner.x,corner.y,bed.width*scale,bed.height*scale);
    if(result.stockOutline?.length){ctx.strokeStyle='#d8bd78';ctx.setLineDash([6,4]);ctx.beginPath();result.stockOutline.forEach((p,i)=>{const q=screen(p);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});ctx.stroke();ctx.setLineDash([]);}

    const progress=Number($('previewProgress').value)/1000,elapsed=total*progress,target=elapsed-(scan?.total||0)
    $('previewClock').textContent=elapsed.toFixed(2)+' / '+total.toFixed(2)+' s'
    const head=$('showPlanned').checked&&scan?.paint(ctx,screen,elapsed,$('showTravel').checked)
    let position=head?screen(head):null,active=null;
    for(const s of segments){
      const a=screen(s.a),b=screen(s.b);const done=target>=s.end;const partial=!done&&target>s.start;
      const visible=$('showPlanned').checked&&(s.tab||!s.travel||$('showTravel').checked);
      ctx.lineWidth=s.tab?3:1;ctx.strokeStyle=s.tab?'#ffcd61':s.sweep?'#55e4eb':s.travel?'#9eaaa1':timing.color(s);ctx.globalAlpha=done?(.8):.14;ctx.setLineDash(s.travel&&!s.tab?[3,5]:[]);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);if(visible)ctx.stroke();
      if(partial){const t=(target-s.start)/(s.end-s.start),p={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};ctx.globalAlpha=.95;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(p.x,p.y);if(visible)ctx.stroke();position=p;active=s;}
      else if(done){position=b;active=s;}
    }
    ctx.lineWidth=1;ctx.globalAlpha=1;ctx.setLineDash([]);
    if(position&&$('showPlanned').checked){ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(position.x,position.y,4,0,Math.PI*2);ctx.fill();}
    if($('showFrame').checked&&result.frame?.length){ctx.strokeStyle='#73c4eb';ctx.setLineDash([6,5]);ctx.beginPath();result.frame.forEach((p,i)=>{const q=screen(p);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});ctx.stroke();ctx.setLineDash([]);}
    for(const p of result.originals||[]){
      if(p.included?!$('showOriginal').checked:!$('showExcluded').checked)continue;
      ctx.strokeStyle=p.included?'#63d7e8':'#ef9ac5';ctx.lineWidth=1.3;ctx.setLineDash(p.included?[6,3]:[2,5]);ctx.beginPath();p.points.forEach((v,i)=>{const q=screen(v);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});ctx.stroke();
    }
    ctx.setLineDash([]);ctx.lineWidth=1;
    if($('showBounds').checked){for(const [kind,color] of [['artwork','#63d7e8'],['output','#b4edcb'],['motion','#efb16c'],['frame','#73c4eb']]){const b=result.reviewBounds?.[kind];if(!b)continue;const q=screen({x:b[0],y:b[3]});ctx.strokeStyle=color;ctx.setLineDash([8,4]);ctx.strokeRect(q.x,q.y,(b[2]-b[0])*scale,(b[3]-b[1])*scale);}ctx.setLineDash([]);}
    if($('showCutDirection').checked && $('showPlanned').checked){
      ctx.save();
      ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.shadowBlur=3;ctx.shadowColor='#000';
      for(const path of result.paths){
        if(path.kind!=='line'||path.operation.kind!=='cut'||path.pass>1||path.programRun>1||path.layerRun>1)continue;
        // A single chevron on the longest segment also works for flattened curves.
        let longest=0,a,b;
        for(let i=1;i<path.points.length;i++){
          const u=path.points[i-1],v=path.points[i],len=Math.hypot(v.x-u.x,v.y-u.y);
          if(len>longest){a=u;b=v;longest=len;}
        }
        if(!longest)continue;
        const u=screen(a),v=screen(b);
        ctx.save();ctx.translate((u.x+v.x)/2,(u.y+v.y)/2);
        ctx.rotate(Math.atan2(v.y-u.y,v.x-u.x));
        ctx.beginPath();ctx.moveTo(-4,-5);ctx.lineTo(4,0);ctx.lineTo(-4,5);ctx.stroke();ctx.restore();
      }
      ctx.restore();
    }
    if(focus)drawDiagnostic(ctx,screen,focus);
    if(head){
      const what=head.travel?'Transfer':('Row '+(head.row+1)+(head.reverse?' ←':' →')+(head.overscan?' overscan':''))
      $('previewPosition').textContent=what+' · '+(head.power?'S'+head.power:'beam off')
    }else $('previewPosition').textContent=`${Math.round(progress*100)}%${active?` · ${active.cooling?'Cooling '+Math.ceil(active.end-target)+' s'+(active.cooling.air?' · air on':''):active.tab?'Holding tab · beam off':active.sweep?'Air sweep':active.travel?'transfer':active.name+' · pass '+active.pass}${active.run?' · program '+active.run+' · layer run '+active.cycle:''}`:''}`;
  }
  function prepare(){
    segments=[];total=0;bounds={minX:0,minY:0,maxX:bed.width,maxY:bed.height};jobBounds={minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity};zoom=1;pan={x:0,y:0};
    const schedule=timeline(result.paths);
    segments=schedule.segments;total=schedule.total;
    renderOrder($('releaseOrder'),result.paths,(index,later,label)=>{
      stop()
      const lines=[result.paths[index].points]
      if(later!==null)lines.push(result.paths[later].points)
      focus={paths:lines,points:lines.map(l=>l[0])}
      $('previewFocus').hidden=false
      $('previewFocusText').textContent=label+' · Gold outlines, pink starts. Timeline near cut completion.'
      const end=segments.find(s=>s.id===index+'.'+(lines[0].length-1))?.end
      $('previewProgress').value=total&&end?1000*(end+(scan?.total||0))/total:1000
      $('previewDialog').showModal()
      const box={minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity}
      for(const line of lines)for(const {x,y} of line){
        box.minX=Math.min(box.minX,x-5);box.maxX=Math.max(box.maxX,x+5)
        box.minY=Math.min(box.minY,y-5);box.maxY=Math.max(box.maxY,y+5)
      }
      fitView(box)
    })
    timing.load(schedule,result.id,result.rehearsalAllowed);
    $('scanSeek').hidden=$('vectorJump').hidden=!result.imageSummary
    if(result.imageSummary){
      const image=getLayout().image
      const {height,config:{y}}=image
      const {rows,left,right}=result.imageSummary
      scan=scanPlayback(image,rows,result.paths[0]?.points[0],result.paths[0]?.travelFeed||3000)
      total+=scan.total
      jobBounds={minX:left,minY:y,maxX:right,maxY:y+height}
      const seek=$('scanNumber')
      seek.value='';seek.max=rows.length;seek.placeholder='1–'+rows.length
      seek.onchange=()=>{
        if(!seek.value||!seek.checkValidity()){seek.reportValidity();return}
        stop()
        $('previewProgress').value=1000*scan.starts[seek.valueAsNumber-1]/total+1e-10
        draw()
      }
      $('vectorJump').onclick=()=>{
        stop()
        $('previewProgress').value=Math.min(1000,1000*scan.total/total+1e-8)
        draw()
      }
    }
    for(const path of result.paths)for(const point of path.points){
      for(const box of [jobBounds,bounds]){
        box.minX=Math.min(box.minX,point.x);box.minY=Math.min(box.minY,point.y);
        box.maxX=Math.max(box.maxX,point.x);box.maxY=Math.max(box.maxY,point.y);
      }
    }
    for(const p of result.stockOutline||[]){bounds.minX=Math.min(bounds.minX,p.x);bounds.minY=Math.min(bounds.minY,p.y);bounds.maxX=Math.max(bounds.maxX,p.x);bounds.maxY=Math.max(bounds.maxY,p.y);}
    for(const p of result.frame||[]){bounds.minX=Math.min(bounds.minX,p.x);bounds.minY=Math.min(bounds.minY,p.y);bounds.maxX=Math.max(bounds.maxX,p.x);bounds.maxY=Math.max(bounds.maxY,p.y);}
    allBounds={...bounds};if(!Number.isFinite(jobBounds.minX))jobBounds=allBounds;
    $('previewBoundsSummary').replaceChildren(...[['artwork','Artwork · cyan'],['output','Cut/engrave · green'],['motion','Motion · orange'],['frame','Frame route · blue']].map(([key,label])=>{const row=document.createElement('div');row.dataset.bounds=key;const b=result.reviewBounds?.[key];row.textContent=label+': '+(b?`${(b[2]-b[0]).toFixed(3)} × ${(b[3]-b[1]).toFixed(3)} mm · X ${b[0].toFixed(3)}…${b[2].toFixed(3)}, Y ${b[1].toFixed(3)}…${b[3].toFixed(3)}`:'none');return row;}));
    $('previewFitArtwork').disabled=!result.reviewBounds?.artwork;$('previewFitOutput').disabled=!result.reviewBounds?.output;
  }
  $('buildPreview').onclick=async()=>{
    if(!canBuild())return;invalidate();const token=revision;setBusy(true);stop();$('previewSummary').textContent='Building from embedded artwork…';const started=performance.now();$('cancelPreview').hidden=false;$('cancelPreview').disabled=false;const timer=setInterval(()=>{$('previewSummary').textContent=`Building from embedded artwork… ${((performance.now()-started)/1000).toFixed(1)} s`;},500);
    try{
      const next=await window.laserTool.study('preview',getLayout());if(token!==revision)return;
      clearFocus();result=next;prepare();renderCapabilities(result,getLayout(),getProfile(),navigate);$('auditLinear').hidden=!result.rehearsalAllowed;const s=result.stats;
      $('previewSummary').textContent=`${s.layers} included layers · ${s.outlines} outlines · ${s.traversals} traversals. ${s.contours} contours. Line length ${s.lengthMm.toFixed(1)} mm; transfers ${s.travelMm.toFixed(1)} mm ${result.placement.mode==='relative'?'(from declared current position)':'(starting position unknown)'}. ${s.coolingSeconds?Number(s.coolingSeconds.toFixed(3))+" s cooling included. ":""}${s.sweepSeconds?s.sweepSeconds.toFixed(1)+" s air sweeps. ":""}Nominal estimate ${s.estimatedMinutes.toFixed(2)} min, excludes acceleration. ${result.rehearsalAllowed?'Rehearsal available.':'Resolve errors to animate; static review available.'}`;
      const gaps=result.paths.filter(p=>p.tab).length;
      if(gaps)$('previewSummary').textContent+=' '+gaps+' tab crossings · gold gaps · tabs retained on every pass.';
      const priority={error:0,warning:1,info:2}
      const ordered=[...result.diagnostics].sort((a,b)=>(priority[a.level]??3)-(priority[b.level]??3))
      if(!result.rehearsalAllowed)explainBlocker(ordered.find(d=>d.level==='error'&&d.target?.setting)||ordered.find(d=>d.level==='error')||{message:'Review the planning diagnostics.'})
      $('previewDiagnostics').replaceChildren(...ordered.map(d=>{const li=document.createElement('li');li.className=d.level;li.dataset.code=d.code;li.textContent=d.message;diagnosticActions(li,d);return li;}));
      $('showPreview').disabled=false;$('exportPlan').disabled=false;$('exportGcode').disabled=!result.rehearsalAllowed;$('loadLab').disabled=!result.rehearsalAllowed;$('loadFrame').disabled=!result.rehearsalAllowed;$('playPreview').disabled=!result.rehearsalAllowed;$('previewProgress').value=1000;
      $('previewIdentity').textContent=`Snapshot ${result.id.slice(0,16)} · Hardware disabled · Playback uses nominal feed times. Estimate excludes acceleration and controller limits. Dashed gray lines are transfers. ${result.placement.mode==='relative'?'Initial travel starts at the declared head position.':'Initial travel is unknown in bed-coordinate mode.'}`;
      if(result.imageSummary){
        const {scans,seconds}=result.imageSummary
        $('loadLab').disabled=$('loadFrame').disabled=$('exportPlan').disabled=true
        $('auditLinear').hidden=true
        $('previewSummary').textContent='Image first · '+scans+' scans · '+seconds.toFixed(1)+' s at feed. Vectors next · '+$('previewSummary').textContent.replace('Rehearsal available.','GRBL file only.')
        $('previewIdentity').textContent='Image first · '+total.toFixed(1)+' s combined nominal, including estimated links. Bounds table, frame and revisit analysis cover vectors only. '+$('previewIdentity').textContent
      }
    }catch(error){clearFocus();result=null;$('previewDiagnostics').replaceChildren();$('showPreview').disabled=true;$('exportPlan').disabled=true;$('exportGcode').disabled=true;$('loadLab').disabled=true;$('loadFrame').disabled=true;$('previewSummary').textContent=error.message;}
    finally{clearInterval(timer);$('cancelPreview').hidden=true;setBusy(false);}
  };
  $('auditLinear').onclick=async()=>{
    if(!result?.rehearsalAllowed||!canBuild())return;
    const token=revision;
    const label=$('auditResult');
    label.textContent='Checking the linear export with the simulator…';
    setBusy(true);
    try{
      const a=await window.laserTool.study('audit-linear',getLayout());
      if(token!==revision)return;
      if(a.planId!==result.id)throw Error('Study changed. Rebuild the preview.');
      label.textContent='Linear export matched · '+a.moves+' moves · '+a.tabs+' tab gaps · '+a.waits+' waits · '+a.sweeps+' sweep paths · '+a.seconds.toFixed(3)+' s nominal. Excludes unknown initial travel and experimental arcs.';
    }catch(error){if(token===revision)label.textContent='Comparison failed · '+error.message;}
    finally{setBusy(false);}
  };
  $('cancelPreview').onclick=async()=>{$('cancelPreview').disabled=true;try{await window.laserTool.study('cancel-preview');}catch(e){$('previewSummary').textContent=e.message;}};
  for(const [id,action] of [['exportPlan','export-plan'],['exportGcode','export-gcode']])$(id).onclick=async()=>{if(!result||!canBuild())return;setBusy(true);try{const mode=action==='export-gcode'&&$('previewArcs').checked?'export-arcs':action;
    const saved=await window.laserTool.study(mode,getLayout());
    if(saved)$('previewSummary').textContent+=` Saved ${saved.name}.`+arcSummary(saved.arcReport);}catch(e){$('previewSummary').textContent=e.message;}finally{setBusy(false);}};
  function clearFocus(){focus=null;$('previewFocus').hidden=true;}
  function diagnosticActions(li,d){
    if(!d.target)return;
    const row=document.createElement('div');row.className='diagnostic-actions';
    const button=(label,action,name)=>{const b=document.createElement('button');b.textContent=label;b.dataset.diagnosticAction=name;b.onclick=()=>{if(result&&canBuild())action();};row.append(b);};
    const t=d.target;
    if(hasDiagnosticLocation(result,d))button('Show location',()=>{const view=diagnosticView(result,d);stop();focus=view;$('previewFocus').hidden=false;$('previewFocusText').textContent=d.message+' Gold: affected paths.'+(view.points.length?' Pink rings: reported endpoints/segment (markers are not to scale).':'');$('previewProgress').value=1000;$('previewDialog').showModal();fitView(view.bounds);},'location');
    if(t.groupId||t.layerId)button(t.groupId?'Show part':'Show layer',()=>navigate(d,result.resolvedOffset,'artwork'),'artwork');
    const labels={operation:'Edit operation…',repair:'Gap repair…',stock:'Edit stock…',placement:'Placement settings',layers:'Layer settings'};
    if(labels[t.setting])button(labels[t.setting],()=>navigate(d,result.resolvedOffset,t.setting),'setting');
    if(row.children.length)li.append(row);
  }
  $('clearPreviewFocus').onclick=()=>{clearFocus();draw();};
  for(const id of ['showFrame','showCutDirection','showTravel','showOriginal','showExcluded','showBounds','showPlanned'])$(id).onchange=draw;
  function fitView(b){bounds={...b};zoom=1;pan={x:0,y:0};draw();}
  $('previewFitJob').onclick=()=>{if(result)fitView(jobBounds);};
  for(const [id,key] of [['previewFitArtwork','artwork'],['previewFitOutput','output']])$(id).onclick=()=>{const b=result?.reviewBounds?.[key];if(b)fitView({minX:b[0],minY:b[1],maxX:b[2],maxY:b[3]});};
  $('previewFitBed').onclick=()=>{if(!result)return;const b={...allBounds};for(const p of result.originals||[])if(p.included||$('showExcluded').checked)for(const q of p.points){b.minX=Math.min(b.minX,q.x);b.minY=Math.min(b.minY,q.y);b.maxX=Math.max(b.maxX,q.x);b.maxY=Math.max(b.maxY,q.y);}fitView(b);};
  canvas.addEventListener('wheel',event=>{event.preventDefault();if(!result)return;const next=Math.max(.1,Math.min(200,zoom*Math.exp(-event.deltaY*.002))),factor=next/zoom,rect=canvas.getBoundingClientRect(),x=event.clientX-rect.left-canvas.clientWidth/2,y=event.clientY-rect.top-canvas.clientHeight/2;pan={x:x-(x-pan.x)*factor,y:y-(y-pan.y)*factor};zoom=next;draw();},{passive:false});
  canvas.onpointerdown=event=>{if(event.button!==0)return;drag={x:event.clientX,y:event.clientY,pan:{...pan}};canvas.setPointerCapture(event.pointerId);};
  canvas.onpointermove=event=>{if(!drag)return;pan={x:drag.pan.x+event.clientX-drag.x,y:drag.pan.y+event.clientY-drag.y};draw();};
  const endPan=()=>{drag=null;};canvas.onpointerup=endPan;canvas.onpointercancel=endPan;canvas.onlostpointercapture=endPan;
  for(const [id,action]of [['loadLab','lab-load'],['loadFrame','lab-frame']])$(id).onclick=async()=>{if(!result||!canBuild())return;setBusy(true);try{const snapshot=await window.laserTool.study(action,getLayout());window.dispatchEvent(new CustomEvent('lab-snapshot',{detail:snapshot}));$('labTab').click();}catch(e){$('previewSummary').textContent=e.message;}finally{setBusy(false);}};
  $('showPreview').onclick=()=>{if(result){$('previewDialog').showModal();draw();}};
  $('closePreview').onclick=()=>{$('previewDialog').close();stop();};$('previewDialog').addEventListener('close',stop);
  $('previewProgress').oninput=()=>{stop();draw();};
  $('playPreview').onclick=()=>{
    if(frame!==null){stop();return;}if(!result?.rehearsalAllowed)return;
    if(Number($('previewProgress').value)>=1000){
      $('previewProgress').value=0
      draw()
    }
    let last=performance.now(),value=Number($('previewProgress').value)
    $('playPreview').textContent='Pause'
    function tick(now){
      const rate=Number($('previewRate').value)
      const ms=rate&&total>0?1000*total/rate:20000
      value=Math.min(1000,value+1000*Math.max(0,now-last)/ms)
      last=now
      $('previewProgress').value=value
      draw()
      if(value>=1000)stop()
      else frame=requestAnimationFrame(tick)
    }
    frame=requestAnimationFrame(tick);
  };
  new ResizeObserver(draw).observe(canvas);
  return {invalidate};
}

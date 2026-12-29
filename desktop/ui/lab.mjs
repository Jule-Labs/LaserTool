export function installLab(onActive){
 const $=id=>document.getElementById(id);let snapshot=null,busy=false,failed=false,lastActive=null;
 const statusText=(id,text)=>{if($(id).textContent!==text)$(id).textContent=text;};
 const active=()=>snapshot&&['Running','Pausing','Paused','Finishing','Jogging (virtual)'].includes(snapshot.state);
 function guidance(value){
  const state=value.state;
  if(state==='Connecting to VirtualCNC')return 'Starting a private simulator. Wait for the connection to finish before loading a plan.';
  if(state==='Prepared (virtual)')return 'Plan loaded. Start the simulation when you have reviewed its placement and settings.';
  if(state==='Finishing'&&value.rehearsal)return value.rehearsal.queued?'All commands accepted. The virtual head is still moving.':'Waiting for the final Idle report.'
  if(state==='Running'||state==='Finishing')return 'Simulation in progress. Pause or Abort remains available.';
  if(state==='Pausing')return 'Waiting for the simulator to stop. Resume becomes available after pause is confirmed.';
  if(state==='Paused')return 'Simulation paused. Resume continues this virtual run; Abort discards it.';
  if(state==='Jogging (virtual)')return 'A finite simulated jog is in progress. Cancel jog stops this move.';
  if(state==='Complete (virtual)')return 'Rehearsal complete. Review the result in history, or load a new plan from Preview.';
  if(state==='Connected / unready')return 'Simulator connected. Build and review a preview, then load the job or unpowered frame.';
  if(state==='Disconnected')return 'Connect a simulator, then review and load a plan from Preview.';
  return 'Reconnect explicitly, then review and load a plan again. Interrupted runs never resume automatically.';
 }
 const time=seconds=>seconds<60?seconds.toFixed(1)+' s':Math.floor(seconds/60)+'m '+Math.floor(seconds%60)+'s'
 function execution(value){
  const r=value.rehearsal,bar=$('labProgressBar')
  $('labExecution').hidden=!r
  bar.setAttribute('aria-label',r?'Simulated motion time':'Acknowledged plan lines')
  bar.max=r?.duration||Math.max(1,value.total)
  bar.value=r?.duration?r.seconds:r?.executed??value.acknowledged
  bar.hidden=!value.total
  if(r){
   $('labExecution').dataset.marking=String(r.power>0)
   statusText('labElapsed',time(r.seconds)+' / '+time(r.duration)+' nominal · '+r.queued+' queued')
   statusText('labCoordinates','XY '+r.position.map(n=>n.toFixed(2)).join(', ')+' mm · '+r.executed+'/'+value.total+' executed')
   statusText('labOutput',value.state==='Prepared (virtual)'?
     r.poweredMoves+' marking moves · peak '+r.peak.toFixed(1)+'% · air '+(r.airUsed?'requested':'off'):
     'Virtual command '+r.power.toFixed(1)+'% · air '+(r.air?'on':'off'))
  }
  window.dispatchEvent(new CustomEvent('rehearsal-position',{detail:r&&active()?r:null}))
 }
 function render(value){snapshot=value;$('virtualCncConnect').disabled=busy||!!active();$('virtualCncStatus').textContent=value.transport?`${value.transport} · physical simulator head ${value.machine?.pos.slice(0,2).map(n=>n.toFixed(2)).join(', ')||'unavailable'} mm · hardware disabled`:'';statusText('labState',value.state==='Finishing'&&value.rehearsal?.queued?'Executing queued moves':value.state);$('labProgress').textContent=`${value.acknowledged}/${value.total} lines acknowledged · ${value.outstandingBytes}/${value.capacity} bytes outstanding`;$('labReason').textContent=value.reason;$('labIdentity').textContent=value.jobId?`Snapshot ${value.jobId.slice(0,16)} · virtual session ${value.session}`:'No immutable plan loaded';$('labLog').textContent=value.log.join('\n');const nextActive=!!active();if(nextActive!==lastActive){lastActive=nextActive;onActive(nextActive);}
  const mode=value.context?.mode,frame=mode==='frame';$('labPlanKind').textContent=value.jobId?(frame?'UNPOWERED FRAME REHEARSAL':mode==='job'?'JOB SIMULATION':'LOADED VIRTUAL PLAN'):'VIRTUAL RUN';$('labStart').textContent=frame?'Start frame simulation':'Start simulation';statusText('labNextStep',guidance(value));$('labPreview').disabled=busy||!!active();$('labStatusCard').dataset.tone=active()?'active':value.state==='Complete (virtual)'?'complete':['Disconnected','Connected / unready','Prepared (virtual)'].includes(value.state)?'idle':'interrupted';execution(value);
  // Normal-state instructions live in Next step. Keep interruption/fault reasons
  // prominent without letting repetitive explanations push Pause/Abort off screen.
  $('labReason').hidden=['Disconnected','Connected / unready','Prepared (virtual)','Running','Pausing','Paused','Finishing','Jogging (virtual)','Complete (virtual)'].includes(value.state);
  const j=value.jog;$('jogStatus').textContent=j?`Jog controller coordinates ${j.position.map(n=>n.toFixed(3)).join(', ')} mm · target ${j.target.map(n=>n.toFixed(3)).join(', ')}${j.cancelled?' · cancelled':''}${j.outputOffAcknowledged?' · output-off acknowledged':''}`:'No jog requested in this session.';for(const id of ['jogUp','jogDown','jogLeft','jogRight'])$(id).disabled=busy||!['Connected / unready','Prepared (virtual)','Complete (virtual)'].includes(value.state);$('jogCancel').disabled=busy||value.state!=='Jogging (virtual)';
  for(const [id,enabled]of [['labStart',value.state==='Prepared (virtual)'],['labPause',['Running','Finishing'].includes(value.state)],['labResume',value.state==='Paused'],['labAbort',active()],['labConnect',!active()],['labDisconnect',value.state!=='Disconnected'],['labAlarm',active()],['labReset',active()],['labError',active()],['labStall',active()],['labTick',active()]])$(id).disabled=failed||busy||!enabled||!!value.transport&&['labAlarm','labReset','labError','labStall','labTick'].includes(id);
 }
 async function request(action,payload){if(busy||failed)return;busy=true;if(action==='virtualcnc-connect')$('virtualCncStatus').textContent='Booting a private Falcon simulator…';if(snapshot)render(snapshot);try{render(await window.laserTool.lab(action,payload));$('labErrorMessage').textContent='';}catch(e){$('labErrorMessage').textContent=e.message;}finally{busy=false;if(snapshot)render(snapshot);}}
 for(const [id,action]of [['virtualCncConnect','virtualcnc-connect'],['labConnect','connect'],['labStart','start'],['labPause','pause'],['labResume','resume'],['labAbort','abort'],['labDisconnect','disconnect'],['labAlarm','alarm'],['labReset','reset'],['labError','error'],['labStall','stall'],['labTick','tick']])$(id).onclick=()=>request(action);
 $('labPreview').onclick=()=>{$('previewTab').click();$('buildPreview').focus();};
 for(const [id,dx,dy]of [['jogUp',0,1],['jogDown',0,-1],['jogLeft',-1,0],['jogRight',1,0]])$(id).onclick=()=>{const step=Number($('jogDistance').value);request('jog',{dx:dx*step,dy:dy*step,feed:Number($('jogFeed').value)});};$('jogCancel').onclick=()=>request('jog-cancel');
 window.addEventListener('lab-snapshot',event=>render(event.detail));
 window.laserTool.onLabSnapshot(value=>render(value));
 window.laserTool.onLabHistoryError(message=>{$('labErrorMessage').textContent='Run history could not be saved: '+message;});
 window.laserTool.onLabFailure(message=>{failed=false;statusText('labState','Interrupted / worker unavailable');$('labErrorMessage').textContent=message;if(snapshot)render({...snapshot,state:'Interrupted / state unknown',reason:message});request('snapshot');});
 window.laserTool.onHostLifecycle(value=>{$('hostStatus').textContent=value.lastEvent||'Host guard active';request('snapshot');});
 const historyDialog=document.createElement('dialog');historyDialog.id='runDetailsDialog';historyDialog.className='tool-dialog';historyDialog.innerHTML='<div class="dialog-heading"><h2>Virtual run details</h2><button id="closeRunDetails">Done</button></div><p id="runDetailsSummary"></p><p id="runDetailsReference" class="muted small-note"></p><pre id="runDetailsSettings"></pre><pre id="runDetailsLog"></pre><p class="error dialog-error"></p>';document.body.append(historyDialog);$('closeRunDetails').onclick=()=>historyDialog.close();
 function showRun(r){$('runDetailsSummary').textContent=`${r.context?.studyName||'Older run — study name unavailable'} · ${r.state} · ${r.acknowledged}/${r.total} lines`;const c=r.context;$('runDetailsReference').textContent=c?`${c.mode==='frame'?'Frame rehearsal':'Job simulation'} · source ${c.sourceHash.slice(0,16)} · ${c.placement.mode} / ${c.placement.anchor} · declared head ${c.placement.x}, ${c.placement.y} mm. Saved coordinates are not physical readiness.`:'This older record has no study/settings context.';$('runDetailsSettings').textContent=c?c.layers.map(l=>`${l.name}: ${l.operation.kind} · ${l.operation.speed??'—'} mm/min · ${l.operation.power??'—'}% · ${l.operation.passes} passes · kerf ${l.operation.kerf} mm · air ${l.operation.airAssist?'on':'off'}`).join('\n'):'';$('runDetailsLog').textContent=[r.reason,...(r.log||[])].join('\n');historyDialog.showModal();}
 $('labHistory').onclick=async()=>{try{const runs=await window.laserTool.study('run-history');$('labHistoryStatus').textContent=runs.length?`${runs.length} saved virtual run${runs.length===1?'':'s'}. Settings are captured at run time; these are not physical material results.`:'No virtual runs recorded yet. Complete or interrupt a rehearsal to add a record.';$('labHistoryList').replaceChildren(...runs.map(r=>{const li=document.createElement('li');li.textContent=`${new Date(r.endedAt).toLocaleString()} · ${r.context?.studyName||r.planId.slice(0,12)} · ${r.state} · ${r.acknowledged}/${r.total} lines`;const b=document.createElement('button');b.textContent='Details…';b.onclick=()=>showRun(r);li.append(' ',b);return li;}));}catch(e){$('labErrorMessage').textContent=e.message;}};
 $('exportRunHistory').onclick=async()=>{try{const result=await window.laserTool.study('export-run-history');if(result)$('labErrorMessage').textContent='Saved '+result.name;}catch(e){$('labErrorMessage').textContent=e.message;}};
 setInterval(()=>{if(snapshot?.transport)request('snapshot');else if(active()&&$('labAutoTick').checked)request('tick');},100);
 request('snapshot');
 return {invalidate(){if(snapshot?.state==='Prepared (virtual)')request('invalidate');}};
}
